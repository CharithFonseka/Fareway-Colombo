import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { APPROVAL_THRESHOLD_KEY } from '../src/billing/approval-gate.js';
import { colomboBusinessDate } from '../src/billing/business-date.js';
import { hashQrToken } from '../src/hotel/access-tokens.js';
import ExcelJS from 'exceljs';

describe.skipIf(!process.env.TEST_DATABASE_URL)(
    'Laundry workflow (PostgreSQL)',
    () => {
        let app: INestApplication;
        let prisma: PrismaService;

        beforeAll(async () => {
            const url = new URL(process.env.TEST_DATABASE_URL!);
            if (!/^\/fareway_test_[a-z0-9]+$/.test(url.pathname)) {
                throw new Error(
                    'A dedicated fareway_test_ database is required',
                );
            }
            vi.stubEnv('DATABASE_URL', url.toString());
            vi.stubEnv(
                'JWT_SECRET',
                'fareway-integration-test-only-secret-123456789',
            );
            vi.stubEnv('INVOICE_EMAIL_ENABLED', 'false');
            vi.stubEnv('ORDER_MESSAGE_ENABLED', 'false');
            const module = await Test.createTestingModule({
                imports: [AppModule],
            }).compile();
            app = module.createNestApplication();
            await app.init();
            prisma = app.get(PrismaService);
            expect(await prisma.staff_user.count()).toBe(0);
        });

        afterAll(async () => {
            if (app) await app.close();
            vi.unstubAllEnvs();
        });

        it('reads timestamps as UTC instants independently of the database timezone', async () => {
            const [row] = await prisma.$queryRaw<{ timezone: string; instant: Date }[]>`
                SELECT current_setting('TimeZone') AS timezone,
                       '2026-12-21T15:30:00+05:30'::timestamptz AS instant
            `;
            expect(row.timezone).toBe('UTC');
            expect(row.instant.toISOString()).toBe('2026-12-21T10:00:00.000Z');
        });

        it('processes staff guest and walk-in orders and a corporate QR order', async () => {
            const password = 'LaundryTest!123';
            const passwordHash = await app.get(PasswordHasher).hash(password);
            const createStaff = (username: string, role: string) =>
                prisma.staff_user.create({
                    data: {
                        username,
                        role,
                        display_name: username,
                        password_hash: passwordHash,
                    },
                });
            const admin = await createStaff('test-admin', 'ADMIN');
            const roomBoy = await createStaff('test-room', 'ROOM_BOY');
            const cashier = await createStaff('test-cashier', 'CASHIER');
            const laundry = await createStaff('test-laundry', 'LAUNDRY_STAFF');
            await prisma.staff_permission_grant.create({
                data: {
                    staff_user_id: admin.id,
                    granted_by_staff_id: admin.id,
                    permission_code: 'MANAGE_QR',
                },
            });
            await prisma.staff_permission_grant.create({
                data: {
                    staff_user_id: cashier.id,
                    granted_by_staff_id: admin.id,
                    permission_code: 'APPLY_DISCOUNTS',
                },
            });
            await prisma.staff_permission_grant.create({
                data: {
                    staff_user_id: laundry.id,
                    granted_by_staff_id: admin.id,
                    permission_code: 'APPLY_DISCOUNTS',
                },
            });
            const past = new Date(Date.now() - 86_400_000);
            await prisma.system_setting.create({
                data: {
                    setting_key: APPROVAL_THRESHOLD_KEY,
                    setting_value: '100000',
                    updated_by_staff_id: admin.id,
                },
            });
            await prisma.tax_rate.create({
                data: {
                    percent: 10,
                    effective_from: past,
                    set_by_staff_id: admin.id,
                },
            });
            const item = await prisma.item_type.create({
                data: { name: 'Test garment' },
            });
            const service = await prisma.service_type.create({
                data: { name: 'Test wash' },
            });
            const tier = await prisma.service_tier.create({
                data: { name: 'Test normal', turnaround_hours: 24 },
            });
            const guest = await prisma.customer.create({
                data: { name: 'Test guest', customer_type: 'GUEST' },
            });
            const room = await prisma.room.create({
                data: { room_no: 'TEST-101', assigned_room_boy_id: roomBoy.id },
            });
            const stay = await prisma.guest_stay.create({
                data: {
                    room_id: room.id,
                    customer_id: guest.id,
                    access_code_hash: 'integration-fixture',
                    checked_in_at: past,
                },
            });
            const corporate = await prisma.customer.create({
                data: {
                    name: 'Test company',
                    customer_type: 'CORPORATE',
                    email: 'company@example.test',
                },
            });
            const account = await prisma.corporate_account.create({
                data: {
                    customer_id: corporate.id,
                    registered_email: 'company@example.test',
                    billing_cycle: 'DAILY',
                },
            });
            await prisma.price_rule.createMany({
                data: ['GUEST', 'WALK_IN', 'CORPORATE'].map((type) => ({
                    customer_type: type,
                    corporate_account_id:
                        type === 'CORPORATE' ? account.id : null,
                    item_type_id: item.id,
                    service_type_id: service.id,
                    unit_price_lkr: 250,
                    effective_from: past,
                })),
            });
            const qrToken = 'isolated-counter-qr-test-token';
            const qr = await prisma.qr_code.create({
                data: {
                    qr_kind: 'COUNTER',
                    token_hash: hashQrToken(qrToken),
                    created_by_staff_id: admin.id,
                },
            });

            const http = request(app.getHttpServer());
            async function login(username: string) {
                const response = await http
                    .post('/auth/token')
                    .send({ username, password })
                    .expect(200);
                const token: string = response.body.accessToken;
                expect(typeof token).toBe('string');
                expect(typeof response.body.expiresIn).toBe('number');
                expect(response.body.expiresIn).toBeGreaterThan(0);
                return `Bearer ${token}`;
            }
            const adminAuth = await login(admin.username);
            const roomAuth = await login(roomBoy.username);
            const cashierAuth = await login(cashier.username);
            const laundryAuth = await login(laundry.username);
            const directory = await http.get('/staff').set('Authorization', adminAuth).expect(200);
            expect(directory.body).toEqual(expect.arrayContaining([
                expect.objectContaining({ id: cashier.id, permissions: ['APPLY_DISCOUNTS'] }),
            ]));
            await http.put(`/staff/${cashier.id}/permissions`)
                .set('Authorization', adminAuth)
                .send({ expectedPermissions: ['APPLY_DISCOUNTS'], permissions: ['APPLY_DISCOUNTS', 'ADJUST_INVOICES'] })
                .expect(200, { permissions: ['APPLY_DISCOUNTS', 'ADJUST_INVOICES'] });
            await http.put(`/staff/${cashier.id}/permissions`)
                .set('Authorization', adminAuth)
                .send({ expectedPermissions: ['APPLY_DISCOUNTS'], permissions: [] })
                .expect(409);
            await http.put(`/staff/${cashier.id}/permissions`)
                .set('Authorization', adminAuth)
                .send({ expectedPermissions: ['APPLY_DISCOUNTS', 'ADJUST_INVOICES'], permissions: ['APPLY_DISCOUNTS'] })
                .expect(200);
            expect(await prisma.staff_permission_grant.count({
                where: { staff_user_id: cashier.id, revoked_at: null },
            })).toBe(1);
            await http.patch(`/staff/${roomBoy.id}/deactivate`)
                .set('Authorization', adminAuth).expect(409);
            const guestMatches = await http.get('/hotel/guests?search=Test%20guest').set('Authorization', adminAuth).expect(200);
            expect(guestMatches.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: guest.id })]));
            const qrDirectory = await http.get('/hotel/qr/directory').set('Authorization', adminAuth).expect(200);
            expect(qrDirectory.body).toEqual(expect.arrayContaining([
                expect.objectContaining({ kind: 'ROOM', roomId: room.id, code: null }),
                expect.objectContaining({ kind: 'COUNTER', code: expect.objectContaining({ id: qr.id }) }),
            ]));
            const roomQr = await http.post(`/hotel/rooms/${room.id}/qr/rotate`).set('Authorization', adminAuth).expect(201);
            const availableServices = [{ itemTypeId: item.id, serviceTypeId: service.id }];
            await http.post('/ordering/qr').send({ qrToken: roomQr.body.token })
                .expect(201, { kind: 'ROOM', roomNo: room.room_no, customerTypes: ['GUEST'], availableServices });
            await http.patch(`/hotel/qr/${roomQr.body.id}/deactivate`).set('Authorization', adminAuth).expect(200);
            await http.post('/ordering/qr').send({ qrToken: roomQr.body.token }).expect(404);
            const customerQr=await http.post(`/hotel/rooms/${room.id}/qr/rotate`).set('Authorization',adminAuth).expect(201);
            await http
                .patch(`/staff/${cashier.id}`)
                .set('Authorization', cashierAuth)
                .send({ displayName: 'Unauthorized edit' })
                .expect(403);
            await http
                .patch(`/staff/${cashier.id}`)
                .set('Authorization', adminAuth)
                .send({ displayName: 'Updated cashier' })
                .expect(200);
            await http
                .patch(`/corporate/accounts/${account.id}`)
                .set('Authorization', adminAuth)
                .send({ creditDays: 7 })
                .expect(200);
            const input = {
                serviceTierId: tier.id,
                items: [
                    {
                        itemTypeId: item.id,
                        serviceTypeId: service.id,
                        quantity: 2,
                    },
                ],
            };
            await prisma.guest_stay.update({where:{id:stay.id},data:{access_code_hash:passwordHash}});
            const guestAccess={qrToken:customerQr.body.token,accessCode:password};
            await http.post('/guest/orders/history').send({...guestAccess,accessCode:'invalid-code'}).expect(401);
            const publicGuest=await http.post('/guest/orders').send({...input,qrToken:customerQr.body.token,handlingNote:'  Fold separately  '}).expect(201);
            await http.post('/guest/orders/history').send(guestAccess).expect(201).expect(response=>expect(response.body).toEqual(expect.arrayContaining([expect.objectContaining({id:publicGuest.body.orderId,status:'REQUESTED',handling_note:'Fold separately',service_tier:expect.objectContaining({name:tier.name})})])));
            await http.get(`/staff/workspace/orders/${publicGuest.body.orderId}`).set('Authorization',roomAuth).expect(200).expect(response=>expect(response.body.handling_note).toBe('Fold separately'));
            await http.post(`/guest/orders/${publicGuest.body.orderId}/cancel`).send(guestAccess).expect(201);
            await http.post('/guest/orders/history').send(guestAccess).expect(201).expect(response=>expect(response.body).toEqual(expect.arrayContaining([expect.objectContaining({id:publicGuest.body.orderId,status:'CANCELLED'})])));
            const qrContext = await http
                .post('/ordering/qr')
                .send({ qrToken })
                .expect(201);
            expect(qrContext.body.customerTypes).toEqual([
                'WALK_IN',
                'CORPORATE',
            ]);
            await http
                .post('/ordering/corporate-identity')
                .send({ qrToken, registeredEmail: account.registered_email })
                .expect(201, { valid: true, availableServices });
            await http
                .post('/ordering/corporate-identity')
                .send({ qrToken, registeredEmail: 'unknown@example.test' })
                .expect(404);
            const quote = await http
                .post('/ordering/quote')
                .send({ ...input, qrToken, customerType: 'WALK_IN' })
                .expect(201);
            expect(quote.body.totalLkr).toBe('550.00');
            const contractQuote = await http
                .post('/staff/workspace/quote')
                .set('Authorization', cashierAuth)
                .send({
                    ...input,
                    customerType: 'CORPORATE',
                    corporateAccountId: account.id,
                })
                .expect(201);
            expect(contractQuote.body.totalLkr).toBe('550.00');
            await http
                .post('/ordering/quote')
                .send({ ...input, qrToken, customerType: 'GUEST' })
                .expect(400);
            const assigned = await http
                .get('/staff/workspace/assigned-stays')
                .set('Authorization', roomAuth)
                .expect(200);
            expect(
                assigned.body.map((entry: { id: string }) => entry.id),
            ).toContain(stay.id);
            await http
                .get('/staff/workspace/dashboard')
                .set('Authorization', cashierAuth)
                .expect(403);
            await http
                .get('/staff/workspace/dashboard')
                .set('Authorization', adminAuth)
                .expect(200);
            await http
                .get('/staff/workspace/qr-codes')
                .set('Authorization', adminAuth)
                .expect(200);
            await http
                .get('/staff/workspace/audit')
                .set('Authorization', adminAuth)
                .expect(200);
            await http
                .get('/staff/workspace/notification-delivery')
                .set('Authorization', adminAuth)
                .expect(200);
            async function ready(
                orderId: string,
                intakeAuth: string,
                freeReturn = false,
            ) {
                const line = await prisma.order_item.findFirstOrThrow({
                    where: { order_id: orderId },
                });
                await http
                    .post(`/staff/intake/orders/${orderId}/receive`)
                    .set('Authorization', intakeAuth)
                    .send({
                        items: [{ orderItemId: line.id, verifiedQuantity: 2 }],
                    })
                    .expect(201);
                const awaitingAssignment = await http
                    .get('/staff/workspace/orders?attention=unassigned&status=RECEIVED&limit=10')
                    .set('Authorization', adminAuth)
                    .expect(200);
                expect(awaitingAssignment.body.rows.map((row: { id: string }) => row.id)).toContain(orderId);
                const dashboard = await http
                    .get('/staff/workspace/dashboard')
                    .set('Authorization', adminAuth)
                    .expect(200);
                expect(dashboard.body.unassigned).toBeGreaterThan(0);
                expect(dashboard.body.exceptions).toEqual(expect.arrayContaining([
                    expect.objectContaining({ id: orderId, kind: 'unassigned' }),
                ]));
                await http
                    .post(`/staff/processing/orders/${orderId}/assign`)
                    .set('Authorization', cashierAuth)
                    .send({ staffId: laundry.id })
                    .expect(403);
                await http
                    .post(`/staff/processing/orders/${orderId}/assign`)
                    .set('Authorization', adminAuth)
                    .send({ staffId: cashier.id })
                    .expect(404);
                await http
                    .post(`/staff/processing/orders/${orderId}/assign`)
                    .set('Authorization', adminAuth)
                    .send({ staffId: laundry.id })
                    .expect(201);
                await http
                    .post(`/staff/processing/orders/${orderId}/assign`)
                    .set('Authorization', adminAuth)
                    .send({ staffId: laundry.id })
                    .expect(409);
                const detail = await http
                    .get(`/staff/workspace/orders/${orderId}`)
                    .set('Authorization', adminAuth)
                    .expect(200);
                expect(detail.body.processing_staff_id).toBe(laundry.id);
                expect(detail.body.adminDetails.items).toEqual(expect.arrayContaining([
                    expect.objectContaining({ id: line.id, unitPriceLkr: '250.00' }),
                ]));
                expect(JSON.stringify(detail.body)).not.toContain('photo_object_key');
                const workerDetail = await http
                    .get(`/staff/workspace/orders/${orderId}`)
                    .set('Authorization', laundryAuth)
                    .expect(200);
                expect(workerDetail.body).not.toHaveProperty('adminDetails');
                expect(workerDetail.body.processingDetails).toEqual(expect.arrayContaining([expect.objectContaining({id:line.id})]));
                await http.get('/staff/workspace/orders?status=WORKING&sort=due').set('Authorization',laundryAuth).expect(200).expect(response=>expect(response.body.rows).toEqual(expect.arrayContaining([expect.objectContaining({id:orderId})])));
                const filtered = await http
                    .get(`/staff/workspace/orders?staffId=${laundry.id}&tierId=${tier.id}&status=RECEIVED`)
                    .set('Authorization', adminAuth)
                    .expect(200);
                expect(filtered.body.rows.map((row: { id: string }) => row.id)).toContain(orderId);
                await http
                    .post(`/staff/processing/orders/${orderId}/start`)
                    .set('Authorization', laundryAuth)
                    .expect(201);
                if (freeReturn) {
                    const logged = await http
                        .post(
                            `/staff/processing/orders/${orderId}/items/${line.id}/issues`,
                        )
                        .set('Authorization', laundryAuth)
                        .send({ type: 'OTHER', note: 'Test issue' })
                        .expect(201);
                    await http.get('/staff/workspace/orders?attention=issues').set('Authorization', adminAuth).expect(200).expect(response => {
                        expect(response.body.rows).toEqual(expect.arrayContaining([expect.objectContaining({ id: orderId })]));
                    });
                    await http
                        .post(`/staff/processing/orders/${orderId}/ready`)
                        .set('Authorization', laundryAuth)
                        .expect(409);
                    await http
                        .post(
                            `/staff/processing/orders/${orderId}/issues/${logged.body.id}/resolve`,
                        )
                        .set('Authorization', laundryAuth)
                        .send({ resolutionNote: 'Test resolution' })
                        .expect(201);
                    await http.get('/staff/workspace/orders?attention=issues').set('Authorization', adminAuth).expect(200).expect(response => {
                        expect(response.body.rows).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: orderId })]));
                    });
                }
                if (freeReturn) {
                    await http
                        .post(
                            `/staff/processing/orders/${orderId}/items/${line.id}/free-return`,
                        )
                        .set('Authorization', laundryAuth)
                        .send({ reason: 'Test free return' })
                        .expect(201);
                }
                await http
                    .post(`/staff/processing/orders/${orderId}/ready`)
                    .set('Authorization', laundryAuth)
                    .expect(201);
                return {
                    items: [{ orderItemId: line.id, handoffQuantity: 2 }],
                };
            }

            const guestOrder = await http
                .post('/staff/orders/guest')
                .set('Authorization', roomAuth)
                .send({ ...input, guestStayId: stay.id })
                .expect(201);
            await http
                .get(`/staff/workspace/orders/${guestOrder.body.orderId}`)
                .set('Authorization', laundryAuth)
                .expect(404);
            const guestQueue = await http
                .get('/staff/workspace/orders?status=REQUESTED')
                .set('Authorization', roomAuth)
                .expect(200);
            expect(guestQueue.body.total).toBe(1);
            const activeWithOrder = await http.get('/hotel/stays/active').set('Authorization', adminAuth).expect(200);
            expect(activeWithOrder.body[0].laundry_order_laundry_order_guest_stay_id_customer_idToguest_stay)
                .toEqual(expect.arrayContaining([expect.objectContaining({ id: guestOrder.body.orderId })]));

            await http
                .patch(`/hotel/stays/${stay.id}/check-out`)
                .set('Authorization', adminAuth)
                .expect(409);
            const categoryQueue = await http
                .get('/staff/workspace/orders?category=GUEST&status=REQUESTED')
                .set('Authorization', adminAuth)
                .expect(200);
            expect(categoryQueue.body.total).toBe(1);
            expect(categoryQueue.body.rows[0].id).toBe(guestOrder.body.orderId);
            await http.get('/staff/workspace/orders?attention=duplicates').set('Authorization', cashierAuth).expect(403);
            await http.get('/staff/workspace/orders?attention=duplicates').set('Authorization', adminAuth).expect(200).expect(response => {
                expect(response.body.rows).toEqual(expect.arrayContaining([expect.objectContaining({ id: guestOrder.body.orderId })]));
            });
            await http.post(`/hotel/orders/${guestOrder.body.orderId}/duplicate-override`).set('Authorization', adminAuth).send({ reason: 'Verified exceptional request' }).expect(201);
            await http.get('/staff/workspace/orders?attention=duplicates').set('Authorization', adminAuth).expect(200).expect(response => {
                expect(response.body.rows).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: guestOrder.body.orderId })]));
            });
            const guestHandoff = await ready(guestOrder.body.orderId, roomAuth);
            const guestBill = await http.get(`/staff/billing/orders/${guestOrder.body.orderId}/bill-preview`).set('Authorization', roomAuth).expect(200);
            expect(guestBill.body).toMatchObject({ totalLkr: '550.00', payableLkr: '550.00' });
            await http.get('/staff/workspace/counter-summary').set('Authorization',roomAuth).expect(200).expect(response=>expect(response.body).toMatchObject({walkIn:0,corporate:0,guestInternal:1}));
            await http.post(`/staff/guest/orders/${guestOrder.body.orderId}/deliver`).set('Authorization', roomAuth).send({...guestHandoff,expectedTotalLkr:'1',expectedTaxRateId:guestBill.body.taxRateId}).expect(409);
            await http
                .post(`/staff/guest/orders/${guestOrder.body.orderId}/deliver`)
                .set('Authorization', roomAuth)
                .send({...guestHandoff,expectedTotalLkr:guestBill.body.totalLkr,expectedTaxRateId:guestBill.body.taxRateId})
                .expect(201);
            await http.get(`/staff/workspace/orders/${guestOrder.body.orderId}`).set('Authorization',roomAuth).expect(200).expect(response=>expect(response.body.guestBill).toMatchObject({total_lkr:'550',folio_posting_folio_posting_invoice_idToinvoice:{status:'PENDING'}}));
            await http
                .patch(`/hotel/stays/${stay.id}/check-out`)
                .set('Authorization', adminAuth)
                .expect(409);
            const folio = await prisma.folio_posting.findFirstOrThrow({
                where: { guest_stay_id: stay.id },
            });
            const activeWithFolio = await http.get('/hotel/stays/active').set('Authorization', adminAuth).expect(200);
            expect(activeWithFolio.body[0].pendingFolioTotalLkr).toBe('550.00');
            await http.get('/staff/billing/folios?status=PENDING').set('Authorization', cashierAuth).expect(200).expect(response=>expect(response.body.rows).toEqual(expect.arrayContaining([expect.objectContaining({id:folio.id,pendingLkr:'550.00',checkoutBlocked:true})])));
            await http.get('/staff/billing/folios').set('Authorization',roomAuth).expect(403);
            await http.post(`/staff/billing/folios/${folio.id}/confirm`).set('Authorization',cashierAuth).send({expectedAmountLkr:'1',expectedStayId:stay.id}).expect(409);

            await http
                .post(`/staff/billing/folios/${folio.id}/confirm`)
                .set('Authorization', cashierAuth)
                .send({ externalReference: 'TEST-FOLIO',expectedAmountLkr:'550.00',expectedStayId:stay.id })
                .expect(201);
            await http.get('/staff/billing/folios?status=POSTED').set('Authorization',cashierAuth).expect(200).expect(response=>expect(response.body.rows).toEqual(expect.arrayContaining([expect.objectContaining({id:folio.id,pendingLkr:'0.00',checkoutBlocked:false})])));
            await http
                .patch(`/hotel/stays/${stay.id}/check-out`)
                .set('Authorization', adminAuth)
                .expect(200);

            await http
                .post('/staff/orders/walk-in')
                .set('Authorization', cashierAuth)
                .send({
                    ...input,
                    name: 'Test walk-in',
                    mobile: '+94771234567',
                    unexpected: true,
                })
                .expect(400);
            const walkIn = await http
                .post('/walk-in/orders')
                .send({
                    ...input,
                    qrToken,
                    name: 'Test walk-in',
                    mobile: '+94771234567',
                })
                .expect(201);
            await http.post('/walk-in/orders/track').send({trackingToken:walkIn.body.trackingToken}).expect(201).expect(response=>expect(response.body).toMatchObject({orderId:walkIn.body.orderId,status:'REQUESTED',serviceTier:{name:tier.name}}));
            const handoff = await ready(walkIn.body.orderId, cashierAuth);
            await http.put('/staff/billing/approval-threshold').set('Authorization', adminAuth).send({ thresholdLkr: '100.00' }).expect(200);
            await http.post(`/staff/${admin.id}/permissions`).set('Authorization', adminAuth).send({ permissionCode: 'APPROVE_HIGH_VALUE_ORDER' }).expect(201);
            await http.post(`/staff/billing/orders/${walkIn.body.orderId}/request-approval`).set('Authorization', cashierAuth).expect(201);
            await http.get(`/staff/billing/orders/${walkIn.body.orderId}/bill-preview`).set('Authorization', cashierAuth).expect(200).expect(response=>expect(response.body).toMatchObject({required:true,approved:null,requestedAt:expect.any(String)}));
            await http.get('/staff/workspace/approvals?status=PENDING').set('Authorization', adminAuth).expect(200).expect(response => {
                expect(response.body.total).toBe(1);
                expect(response.body.requests[0]).toMatchObject({ id: walkIn.body.orderId });
            });
            const approvalPreview = await http.get(`/staff/billing/orders/${walkIn.body.orderId}/approval`).set('Authorization', adminAuth).expect(200);
            await http.post(`/staff/billing/orders/${walkIn.body.orderId}/approve`).set('Authorization', adminAuth).send({ expectedTotalLkr: '1', expectedTaxRateId: approvalPreview.body.taxRateId }).expect(409);
            await http.post(`/staff/billing/orders/${walkIn.body.orderId}/approve`).set('Authorization', adminAuth).send({ expectedTotalLkr: approvalPreview.body.totalLkr, expectedTaxRateId: approvalPreview.body.taxRateId }).expect(201);
            await http.get('/staff/workspace/approvals?status=PENDING').set('Authorization', adminAuth).expect(200).expect(response => {
                expect(response.body.total).toBe(0);
            });
            await http.put('/staff/billing/approval-threshold').set('Authorization', adminAuth).send({ thresholdLkr: '100000' }).expect(200);
            await http
                .post(
                    `/staff/billing/orders/${walkIn.body.orderId}/request-approval`,
                )
                .set('Authorization', roomAuth)
                .expect(404);
            await http
                .post(`/staff/walk-in/orders/${walkIn.body.orderId}/collect`)
                .set('Authorization', cashierAuth)
                .send({
                    ...handoff,
                    payments: [{ method: 'CASH', amountLkr: '1' }],
                })
                .expect(409);
            expect(
                (
                    await prisma.laundry_order.findUniqueOrThrow({
                        where: { id: walkIn.body.orderId },
                    })
                ).status,
            ).toBe('READY');
            const reviewed = await http.post(`/staff/billing/orders/${walkIn.body.orderId}/bill-preview`).set('Authorization',cashierAuth).send({discount:{type:'MANUAL_DISCOUNT',amountLkr:'50',expectedPayableLkr:'550',reason:'Test discount'}}).expect(201);
            expect(reviewed.body).toMatchObject({totalLkr:'550.00',payableLkr:'500.00',discountLkr:'50.00'});
            await http.post(`/staff/walk-in/orders/${walkIn.body.orderId}/collect`).set('Authorization',cashierAuth).send({...handoff,expectedTotalLkr:'1',expectedTaxRateId:reviewed.body.taxRateId,payments:[{method:'CASH',amountLkr:'550'}]}).expect(409);
            const collect = await http
                .post(`/staff/walk-in/orders/${walkIn.body.orderId}/collect`)
                .set('Authorization', cashierAuth)
                .send({
                    ...handoff,
                    expectedTotalLkr:reviewed.body.totalLkr,expectedTaxRateId:reviewed.body.taxRateId,expectedPayableLkr:reviewed.body.payableLkr,
                    discount: {
                        type: 'MANUAL_DISCOUNT',
                        amountLkr: '50',
                        expectedPayableLkr: '550',
                        reason: 'Test discount',
                    },
                    payments: [
                        { method: 'CASH', amountLkr: '200' },
                        { method: 'CARD', amountLkr: '300', cardLast4: '1234' },
                    ],
                })
                .expect(201);
            expect(collect.body.taxLkr).toBe('50.00');
            expect(collect.body.payableLkr).toBe('500.00');
            expect(collect.body.paymentIds).toHaveLength(2);
            await http.post('/walk-in/orders/track').send({trackingToken:walkIn.body.trackingToken}).expect(201).expect(response=>expect(response.body).toMatchObject({status:'COLLECTED',receipt:{invoice_no:expect.any(String),status:'PAID'}}));
            const invoiceLookup = await http
                .get(`/staff/workspace/invoices/${collect.body.invoiceId}`)
                .set('Authorization', cashierAuth)
                .expect(200);
            expect(invoiceLookup.body.payment).toHaveLength(2);
            expect(invoiceLookup.body.payment).toEqual(expect.arrayContaining([expect.objectContaining({method:'CARD',maskedReference:'•••• 1234'})]));
            expect(invoiceLookup.body.payment[0]).not.toHaveProperty('card_last4');
            await http.get(`/staff/workspace/invoices?orderId=${walkIn.body.orderId}`).set('Authorization',cashierAuth).expect(200).expect(response=>expect(response.body).toEqual([expect.objectContaining({id:collect.body.invoiceId})]));
            expect(invoiceLookup.body).not.toHaveProperty('access_token_hash');
            expect(
                await prisma.payment.count({
                    where: { id: { in: collect.body.paymentIds } },
                }),
            ).toBe(2);

            const freeOrder = await http
                .post('/staff/orders/walk-in')
                .set('Authorization', cashierAuth)
                .send({
                    ...input,
                    name: 'Test walk-in',
                    mobile: '+94771234567',
                })
                .expect(201);
            const freeHandoff = await ready(
                freeOrder.body.orderId,
                cashierAuth,
                true,
            );
            const freeInvoice = await http
                .post(`/staff/walk-in/orders/${freeOrder.body.orderId}/collect`)
                .set('Authorization', cashierAuth)
                .send(freeHandoff)
                .expect(201);
            expect(freeInvoice.body.payableLkr).toBe('0.00');
            expect(freeInvoice.body.paymentIds).toEqual([]);
            const statement = await http
                .post('/staff/billing/consolidated-bill')
                .set('Authorization', cashierAuth)
                .send({
                    invoiceIds: [
                        collect.body.invoiceId,
                        freeInvoice.body.invoiceId,
                    ],
                })
                .expect(201);
            expect(statement.body.totalLkr).toBe('500.00');
            expect(statement.body.outstandingLkr).toBe('0.00');

            const qrOrder = await http
                .post('/corporate/orders')
                .send({
                    ...input,
                    qrToken,
                    registeredEmail: account.registered_email,
                })
                .expect(201);
            const corporateHandoff = await ready(
                qrOrder.body.orderId,
                cashierAuth,
            );
            await http.get(`/staff/billing/orders/${qrOrder.body.orderId}/bill-preview`).set('Authorization',cashierAuth).expect(200).expect(response=>expect(response.body.company).toMatchObject({registered_email:account.registered_email,billing_cycle:'DAILY'}));
            await http
                .post(`/staff/corporate/orders/${qrOrder.body.orderId}/collect`)
                .set('Authorization', cashierAuth)
                .send(corporateHandoff)
                .expect(201);
            expect(
                (
                    await prisma.laundry_order.findUniqueOrThrow({
                        where: { id: qrOrder.body.orderId },
                    })
                ).status,
            ).toBe('COLLECTED');
            await http
                .patch(`/corporate/accounts/${account.id}`)
                .set('Authorization', adminAuth)
                .send({ isActive: false })
                .expect(409);
            await http
                .patch(`/hotel/qr/${qr.id}/deactivate`)
                .set('Authorization', adminAuth)
                .expect(200);
            await http
                .post('/corporate/orders')
                .send({
                    ...input,
                    qrToken,
                    registeredEmail: account.registered_email,
                })
                .expect(401);

            await prisma.staff_permission_grant.create({
                data: { staff_user_id: admin.id, granted_by_staff_id: admin.id, permission_code: 'EDIT_PRICES' },
            });
            const customer = await prisma.customer.findFirstOrThrow({ where: { customer_type: 'WALK_IN' } });
            await http.patch(`/staff/orders/customers/${customer.id}`).set('Authorization', adminAuth)
                .send({ name: 'Updated walk-in', mobile: customer.mobile, email: 'walkin@example.test', channel: 'EMAIL' }).expect(200);
            expect((await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).notification_channel).toBe('EMAIL');
            const companies = await http.get('/corporate/accounts').set('Authorization', adminAuth).expect(200);
            expect(companies.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: account.id, outstandingLkr: '0.00' })]));
            const newCompany = await http.post('/corporate/accounts').set('Authorization', adminAuth)
                .send({ name: 'New contract', registeredEmail: 'new@example.test', billingCycle: 'MONTHLY', creditDays: 30, mobile: '+94771234568', notificationChannel: 'WHATSAPP' }).expect(201);
            const additionalItem = await http.post('/catalog/items').set('Authorization', adminAuth).send({ name: 'New garment', handlingNote: 'Gentle' }).expect(201);
            const additionalService = await http.post('/catalog/services').set('Authorization', adminAuth).send({ name: 'New service' }).expect(201);
            const newTier = await http.post('/catalog/tiers').set('Authorization', adminAuth).send({ name: 'Test fast', turnaroundHours: 4, surchargePercent: '20' }).expect(201);
            await http.patch(`/catalog/tiers/${newTier.body.id}`).set('Authorization', adminAuth).send({ surchargePercent: '25' }).expect(200);
            const effectiveFrom = new Date(Date.now() + 86400000).toISOString();
            const contract = await http.post(`/corporate/accounts/${newCompany.body.id}/price-rules`).set('Authorization', adminAuth).send({ itemTypeId: additionalItem.body.id, serviceTypeId: additionalService.body.id, unitPriceLkr: '300', effectiveFrom: past.toISOString() }).expect(201);
            await http.post(`/catalog/price-rules/${contract.body.id}/replace`).set('Authorization', adminAuth).send({ unitPriceLkr: '350', effectiveFrom }).expect(201);
            const previous = await prisma.price_rule.findUniqueOrThrow({ where: { id: contract.body.id } });
            expect(previous.unit_price_lkr.toFixed(2)).toBe('300.00');
            expect(previous.effective_until?.toISOString()).toBe(effectiveFrom);
            const contractPairs = [{ itemTypeId: additionalItem.body.id, serviceTypeId: additionalService.body.id }];
            // A scheduled price does not make a service selectable today.
            await prisma.price_rule.create({
                data: {
                    customer_type: 'WALK_IN',
                    item_type_id: additionalItem.body.id,
                    service_type_id: additionalService.body.id,
                    unit_price_lkr: 100,
                    effective_from: new Date(effectiveFrom),
                },
            });
            const counter = await http.post('/hotel/qr/counter/rotate')
                .set('Authorization', adminAuth).expect(201);
            const activeToken = counter.body.token;
            await http.post('/ordering/corporate-identity')
                .send({ qrToken: activeToken, registeredEmail: 'new@example.test' })
                .expect(201, { valid: true, availableServices: contractPairs });
            await http.post('/ordering/corporate-identity')
                .send({ qrToken: activeToken, registeredEmail: account.registered_email })
                .expect(201, { valid: true, availableServices });
            const availability = '/staff/workspace/available-services';
            const accountQuery = { customerType: 'CORPORATE', corporateAccountId: newCompany.body.id };
            await http.get(availability).query(accountQuery).set('Authorization', cashierAuth)
                .expect(200, contractPairs);
            await http.get(availability).query(accountQuery).set('Authorization', roomAuth).expect(403);
            await http.get(availability).query({ customerType: 'CORPORATE' })
                .set('Authorization', cashierAuth).expect(400);
            await http.get(availability).query({ ...accountQuery, customerType: 'GUEST' })
                .set('Authorization', adminAuth).expect(400);
            await http.get(availability).query({ customerType: 'GUEST' })
                .set('Authorization', roomAuth).expect(200, availableServices);
            const walkRule = await prisma.price_rule.findFirstOrThrow({
                where: { customer_type: 'WALK_IN', item_type_id: item.id, service_type_id: service.id },
            });
            await http.post(`/catalog/price-rules/${walkRule.id}/replace`).set('Authorization', adminAuth).send({ unitPriceLkr: '275', effectiveFrom }).expect(201);
            await http.post('/ordering/qr').send({ qrToken: activeToken })
                .expect(201, { kind: 'COUNTER', customerTypes: ['WALK_IN', 'CORPORATE'], availableServices });
            expect((await prisma.order_item.findFirstOrThrow({ where: { order_id: walkIn.body.orderId } })).unit_price_lkr.toFixed(2)).toBe('250.00');
            await http.post('/catalog/tax-rates').set('Authorization', adminAuth).send({ percent: '12', effectiveFrom }).expect(201);
            expect((await prisma.invoice.findUniqueOrThrow({ where: { id: collect.body.invoiceId } })).tax_percent.toFixed(2)).toBe('10.00');
            await http.put('/staff/billing/approval-threshold').set('Authorization', adminAuth).send({ thresholdLkr: '12000' }).expect(200);
            await http.get('/staff/billing/approval-threshold').set('Authorization', adminAuth).expect(200).expect(response => {
                expect(response.body.thresholdLkr).toBe('12000.00');
            });
            await http.post('/catalog/tax-rates').set('Authorization', cashierAuth).send({ percent: '12', effectiveFrom }).expect(403);

            const date = colomboBusinessDate(new Date());
            const day = date.toISOString().slice(0, 10);
            const previousDay = colomboBusinessDate(past).toISOString().slice(0, 10);
            // Move this test-only collected order into a completed billing period.
            await prisma.laundry_order.update({ where: { id: qrOrder.body.orderId }, data: { completed_at: past } });
            const cyclePath = `/corporate/accounts/${account.id}/invoices`;
            await http.post(`${cyclePath}/preview`).set('Authorization', adminAuth).send({ periodStart: day }).expect(409);
            await http.post(`${cyclePath}/preview`).set('Authorization', cashierAuth).send({ periodStart: previousDay }).expect(403);
            const previewCycle = await http.post(`${cyclePath}/preview`).set('Authorization', adminAuth).send({ periodStart: previousDay }).expect(201);
            expect(previewCycle.body.orderCount).toBe(1);
            expect(previewCycle.body.orders[0].id).toBe(qrOrder.body.orderId);
            expect(await prisma.invoice_line.count({ where: { order_id: qrOrder.body.orderId } })).toBe(0);
            const confirmation = { periodStart: previousDay, expectedTaxRateId: previewCycle.body.taxRateId, expectedOrderIds: [qrOrder.body.orderId] };
            await http.post(cyclePath).set('Authorization', adminAuth).send({ ...confirmation, expectedTotalLkr: '1' }).expect(409);
            const issuedCycle = await http.post(cyclePath).set('Authorization', adminAuth).send({ ...confirmation, expectedTotalLkr: previewCycle.body.totalLkr }).expect(201);
            const invoiceToken='z'.repeat(43);
            await prisma.invoice.update({where:{id:issuedCycle.body.invoiceId},data:{access_token_hash:hashQrToken(invoiceToken),access_expires_at:effectiveFrom}});
            await http.post('/corporate/invoices/history').send({token:invoiceToken}).expect(201).expect(response=>expect(response.body).toMatchObject({companyName:corporate.name,billingCycle:'DAILY',creditDays:7,invoices:expect.arrayContaining([expect.objectContaining({invoice_no:issuedCycle.body.invoiceNo})])}));
            await http.post('/corporate/invoices/view').send({token:invoiceToken,invoiceNo:issuedCycle.body.invoiceNo}).expect(201);
            expect(issuedCycle.body.totalLkr).toBe(previewCycle.body.totalLkr);
            await http.get(`/staff/workspace/invoices?periodDate=${previousDay}`).set('Authorization',cashierAuth).expect(200).expect(response=>expect(response.body).toEqual([expect.objectContaining({id:issuedCycle.body.invoiceId})]));
            expect(await prisma.notification.count({ where: { invoice_id: issuedCycle.body.invoiceId, event_name: 'CORPORATE_INVOICE_EMAIL', status: 'PENDING' } })).toBe(1);
            await http.post(cyclePath).set('Authorization', adminAuth).send({ ...confirmation, expectedTotalLkr: previewCycle.body.totalLkr }).expect(409);
            for (const permissionCode of ['APPLY_DISCOUNTS', 'ADJUST_INVOICES', 'CLOSE_DAY']) {
                await http.post(`/staff/${admin.id}/permissions`).set('Authorization', adminAuth).send({ permissionCode }).expect(201);
            }
            const billingInvoice = `/staff/billing/invoices/${issuedCycle.body.invoiceId}`;
            const corrected = (Number(issuedCycle.body.totalLkr)+100).toFixed(2);
            await http.post(`${billingInvoice}/adjust`).set('Authorization', adminAuth).send({ type: 'PRICE_CHANGE', expectedPayableLkr: issuedCycle.body.totalLkr, correctedPayableLkr: corrected, reason: 'Development test correction' }).expect(201);
            const coupon = await http.post('/staff/billing/coupons').set('Authorization', adminAuth).send({ code: 'WORKFLOW20', discountType: 'FIXED', discountValue: '20', validFrom: past.toISOString(), validUntil: effectiveFrom }).expect(201);
            await http.get('/staff/billing/coupons').set('Authorization', cashierAuth).expect(403);
            await http.get('/staff/billing/coupons').set('Authorization', adminAuth).expect(200).expect(response => {
                expect(response.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: coupon.body.id, invoice_adjustment: null })]));
            });
            await http.post(`${billingInvoice}/discount`).set('Authorization', adminAuth).send({ type: 'COUPON', expectedPayableLkr: corrected, couponCode: 'WORKFLOW20', reason: 'Development coupon' }).expect(201);
            await http.get('/staff/billing/coupons').set('Authorization', adminAuth).expect(200).expect(response => {
                expect(response.body[0].invoice_adjustment.invoice_id).toBe(issuedCycle.body.invoiceId);
            });
            const counterCoupon=await http.post('/staff/billing/coupons').set('Authorization',adminAuth).send({code:'COUNTER50',discountType:'FIXED',discountValue:'50',validFrom:past.toISOString(),validUntil:effectiveFrom}).expect(201);
            const couponOrder=await http.post('/staff/orders/walk-in').set('Authorization',cashierAuth).send({...input,name:'Updated walk-in',mobile:'+94771234567'}).expect(201);
            const couponHandoff=await ready(couponOrder.body.orderId,cashierAuth);
            const couponDraft={type:'COUPON',couponCode:'COUNTER50',expectedPayableLkr:'550',reason:'Counter coupon'};
            const couponPreview=await http.post(`/staff/billing/orders/${couponOrder.body.orderId}/bill-preview`).set('Authorization',cashierAuth).send({discount:couponDraft}).expect(201);
            expect(couponPreview.body.payableLkr).toBe('500.00');
            expect(await prisma.invoice_adjustment.count({where:{coupon_id:counterCoupon.body.id}})).toBe(0);
            await http.post(`/staff/walk-in/orders/${couponOrder.body.orderId}/collect`).set('Authorization',cashierAuth).send({...couponHandoff,discount:couponDraft,expectedTotalLkr:couponPreview.body.totalLkr,expectedTaxRateId:couponPreview.body.taxRateId,expectedPayableLkr:couponPreview.body.payableLkr,payments:[{method:'BANK_TRANSFER',amountLkr:'500',bankReference:'COUNTER-BANK'}]}).expect(201);
            expect(await prisma.invoice_adjustment.count({where:{coupon_id:counterCoupon.body.id}})).toBe(1);
            await http.get(`/staff/workspace/invoices?invoiceType=CORPORATE&adjustmentsOnly=true&from=${day}&to=${day}`).set('Authorization', adminAuth).expect(200).expect(response => {
                expect(response.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: issuedCycle.body.invoiceId, payableLkr: (Number(corrected)-20).toFixed(2) })]));
            });
            expect((await prisma.invoice.findUniqueOrThrow({ where: { id: issuedCycle.body.invoiceId } })).total_lkr.toFixed(2)).toBe(issuedCycle.body.totalLkr);
            const settlementPath=`/staff/billing/corporate/invoices/${issuedCycle.body.invoiceId}/settle`;
            const payable=(Number(corrected)-20).toFixed(2);
            await http.post(settlementPath).set('Authorization',cashierAuth).send({expectedOutstandingLkr:'1',payment:{method:'BANK_TRANSFER',amountLkr:'100',bankReference:'TEST-BANK-1234'}}).expect(409);
            await http.post(settlementPath).set('Authorization',cashierAuth).send({expectedOutstandingLkr:payable,payment:{method:'BANK_TRANSFER',amountLkr:'100',bankReference:'TEST-BANK-1234'}}).expect(201);
            const remaining=(Number(payable)-100).toFixed(2);
            await http.get(`/staff/workspace/invoices/${issuedCycle.body.invoiceId}`).set('Authorization',cashierAuth).expect(200).expect(response=>expect(response.body).toMatchObject({status:'PART_PAID',outstandingLkr:remaining,payment:expect.arrayContaining([expect.objectContaining({maskedReference:'•••• 1234'})])}));
            await http.post(settlementPath).set('Authorization',cashierAuth).send({expectedOutstandingLkr:remaining,payment:{method:'CARD',amountLkr:remaining,cardLast4:'5678'}}).expect(201);
            await http.get(`/staff/workspace/invoices/${issuedCycle.body.invoiceId}`).set('Authorization',cashierAuth).expect(200).expect(response=>expect(response.body).toMatchObject({status:'PAID',outstandingLkr:'0.00'}));
            await http.get('/staff/workspace/customers?category=WALK_IN&mobile=%2B94%2077%201234567').set('Authorization',cashierAuth).expect(200).expect(response=>{
                expect(response.body).toEqual([expect.objectContaining({id:customer.id})]);
            });
            await http.get('/staff/workspace/counter-summary').set('Authorization',adminAuth).expect(403);
            const internalOrder = await http.post('/staff/internal/orders').set('Authorization',cashierAuth).send(input).expect(201);
            const internalId=internalOrder.body.orderId;
            await http.get('/staff/workspace/orders?active=true&category=INTERNAL&source=STAFF').set('Authorization',cashierAuth).expect(200).expect(response=>{
                expect(response.body.rows).toEqual(expect.arrayContaining([expect.objectContaining({id:internalId,status:'REQUESTED'})]));
            });
            const internalLine=await prisma.order_item.findFirstOrThrow({where:{order_id:internalId}});
            const internalReceive='/staff/intake/orders/'+internalId+'/receive';
            await http.post(internalReceive).set('Authorization',cashierAuth).send({items:[{orderItemId:internalLine.id,verifiedQuantity:1}]}).expect(400);
            await http.post(internalReceive).set('Authorization',cashierAuth).send({items:[{orderItemId:internalLine.id,verifiedQuantity:1,correctionReason:'One garment missing',issues:[{type:'MISSING',note:'One garment absent'}]}]}).expect(201);
            await http.get('/staff/workspace/orders/'+internalId).set('Authorization',cashierAuth).expect(200).expect(response=>{
                expect(response.body.intakeDetails[0].countChanges[0]).toMatchObject({old_qty:2,new_qty:1,reason:'One garment missing'});
            });
            await http.post('/staff/processing/orders/'+internalId+'/assign').set('Authorization',adminAuth).send({staffId:laundry.id}).expect(201);
            await http.post('/staff/processing/orders/'+internalId+'/start').set('Authorization',laundryAuth).expect(201);
            const issue=await prisma.item_issue.findFirstOrThrow({where:{order_item_id:internalLine.id}});
            await http.post('/staff/processing/orders/'+internalId+'/issues/'+issue.id+'/resolve').set('Authorization',laundryAuth).send({resolutionNote:'Missing garment confirmed'}).expect(201);
            await http.post('/staff/internal/orders/'+internalId+'/ready').set('Authorization',laundryAuth).expect(201);
            await http.get('/staff/workspace/counter-summary').set('Authorization',cashierAuth).expect(200).expect(response=>{expect(response.body.guestInternal).toBeGreaterThan(0)});
            await http.get('/staff/workspace/orders?status=READY&readyFrom='+day).set('Authorization',cashierAuth).expect(200).expect(response=>{expect(response.body.rows).toEqual(expect.arrayContaining([expect.objectContaining({id:internalId})]))});
            await http.post('/staff/internal/orders/'+internalId+'/collect').set('Authorization',cashierAuth).send({items:[{orderItemId:internalLine.id,handoffQuantity:1}]}).expect(201);
            expect(await prisma.invoice_line.count({where:{order_id:internalId}})).toBe(0);
            const opened = await http.post('/staff/billing/day-end').set('Authorization', adminAuth).send({ businessDate: day, openingFloatLkr: '100', tasks: ['Test receipt review','Test cash count'] }).expect(201);
            await http.get('/staff/billing/day-end').set('Authorization', adminAuth).expect(200).expect(response => {
                expect(response.body.rows[0].id).toBe(opened.body.id);
            });
            const dayPath = `/staff/billing/day-end/${opened.body.id}`;
            const detail = await http.get(dayPath).set('Authorization', adminAuth).expect(200);
            expect(detail.body.expected_cash_lkr).toBe('300.00');
            await http.post(`${dayPath}/close`).set('Authorization', adminAuth).send({ countedCashLkr: '300' }).expect(409);
            for (const task of detail.body.day_end_task) await http.post(`${dayPath}/tasks/${task.id}/complete`).set('Authorization', adminAuth).expect(201);
            await http.post(`${dayPath}/close`).set('Authorization', adminAuth).send({ countedCashLkr: '299' }).expect(409);
            await http.post(`${dayPath}/close`).set('Authorization', adminAuth).send({ countedCashLkr: '300' }).expect(201);
            await http.get(dayPath).set('Authorization', adminAuth).expect(200).expect(response => {
                expect(response.body.status).toBe('CLOSED');
                expect(response.body.counted_cash_lkr).toBe('300');
            });
            const report = await http
                .post('/staff/reports/custom')
                .set('Authorization', adminAuth)
                .send({
                    from: day,
                    to: day,
                    dataset: 'payments',
                    columns: ['method', 'amountLkr'],
                    filters: [{ column: 'method', value: 'CASH' }],
                })
                .expect(201);
            expect(report.body.rows).toEqual([['CASH', '200.00']]);
            const config = await http.get('/staff/reports/configuration').set('Authorization', adminAuth).expect(200);
            expect(config.body.cutoffDate).toBe(day);
            expect(config.body.datasets.payments).toContain('amountLkr');
            const openDate = colomboBusinessDate(past).toISOString().slice(0,10);
            const gap = await http.post('/staff/reports/custom').set('Authorization', adminAuth).send({from:openDate,to:openDate,dataset:'completedLaundry',columns:['orderRef']}).expect(201);
            expect(gap.body.rows).toEqual([]);
            await http.get('/staff/reports/configuration').set('Authorization', cashierAuth).expect(403);
            await http.get(`/staff/reports/custom/jobs/${report.body.id}`).set('Authorization', adminAuth).expect(200).expect(response=>{
                expect(response.body.result.rows).toEqual(report.body.rows);
            });
            const excel = await http.get(`/staff/reports/custom/results/${report.body.id}/excel`).set('Authorization', adminAuth).buffer(true).parse((response,callback)=>{
                const chunks: Buffer[]=[];
                response.on('data',(chunk:Buffer)=>chunks.push(chunk));
                response.on('end',()=>callback(null,Buffer.concat(chunks)));
            }).expect(200);
            const workbook = new ExcelJS.Workbook();
            await workbook.xlsx.load(excel.body);
            expect(workbook.getWorksheet('Report')?.getRow(2).values).toEqual([undefined,'CASH','200.00']);
            expect(workbook.getWorksheet('Report information')?.getRow(4).getCell(2).value).toBe(day);
            const delivery = await http.get('/staff/workspace/notification-delivery?scope=all&channel=EMAIL&recipientType=CORPORATE').set('Authorization', adminAuth).expect(200);
            expect(delivery.body).toEqual(expect.arrayContaining([expect.objectContaining({invoice_id:issuedCycle.body.invoiceId,recipientType:'CORPORATE',status:'PENDING'})]));
            expect(delivery.body.every((row:{destination:string})=>row.destination.includes('•••@'))).toBe(true);
            expect(JSON.stringify(delivery.body)).not.toContain(account.registered_email);
            await http.get('/staff/workspace/notification-delivery/summary').set('Authorization', cashierAuth).expect(403);
            const audit = await http.get(`/staff/workspace/audit?search=${issuedCycle.body.invoiceNo}&action=ISSUE_CORPORATE_CYCLE_INVOICE`).set('Authorization', adminAuth).expect(200);
            expect(audit.body).toEqual(expect.arrayContaining([expect.objectContaining({reference:issuedCycle.body.invoiceNo,invoiceId:issuedCycle.body.invoiceId})]));
            const inbox = await http.get('/staff/notifications?status=PENDING').set('Authorization', adminAuth).expect(200);
            expect(inbox.body.length).toBeGreaterThan(0);
            const notificationId=inbox.body[0].id;
            await http.post('/staff/notifications/acknowledge').set('Authorization', cashierAuth).send({ids:[notificationId]}).expect(404);
            await http.post('/staff/notifications/acknowledge').set('Authorization', adminAuth).send({ids:[notificationId]}).expect(201,{acknowledged:1});
            await http.post('/staff/notifications/acknowledge').set('Authorization', adminAuth).send({ids:[notificationId]}).expect(201,{acknowledged:0});
            await http
                .post('/staff/reports/custom')
                .set('Authorization', adminAuth)
                .send({
                    from: day,
                    to: day,
                    dataset: 'payments',
                    columns: ['card_last4'],
                })
                .expect(400);
        }, 30_000);
    },
);
