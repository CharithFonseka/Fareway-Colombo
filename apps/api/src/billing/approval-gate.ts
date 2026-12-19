import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';

export const APPROVAL_THRESHOLD_KEY =
    'HIGH_VALUE_ORDER_THRESHOLD_LKR';

export async function requireHighValueApproval(
    tx: Prisma.TransactionClient,
    orderId: string,
    total: Prisma.Decimal,
    taxRateId: string,
) {
    const setting = await tx.system_setting.findUnique({
        where: {
            setting_key: APPROVAL_THRESHOLD_KEY,
        },
    });

    if (!setting) {
        throw new ConflictException(
            'Admin must configure the approval threshold',
        );
    }

    const threshold = new Prisma.Decimal(setting.setting_value);

    if (total.lte(threshold)) {
        return null;
    }

    const approval = await tx.audit_event.findFirst({
        where: {
            entity_name: 'laundry_order',
            entity_id: orderId,
            action: 'APPROVE_HIGH_VALUE_ORDER',
            AND: [
                {
                    details: {
                        path: ['totalLkr'],
                        equals: total.toFixed(2),
                    },
                },
                {
                    details: {
                        path: ['taxRateId'],
                        equals: taxRateId,
                    },
                },
            ],
        },
        orderBy: { occurred_at: 'desc' },
    });

    if (!approval?.actor_staff_id) {
        throw new ConflictException(
            'High-value order requires Admin approval',
        );
    }

    const approver = await tx.staff_user.findUnique({
        where: { id: approval.actor_staff_id },
        select: { is_active: true, role: true },
    });

    const grant = await tx.staff_permission_grant.findFirst({
        where: {
            staff_user_id: approval.actor_staff_id,
            permission_code: 'APPROVE_HIGH_VALUE_ORDER',
            revoked_at: null,
        },
    });

    if (!approver?.is_active || approver.role !== 'ADMIN' || !grant) {
        throw new ConflictException('Order approval is no longer valid');
    }

    return {
        approvedByStaffId: approval.actor_staff_id,
        approvedAt: approval.occurred_at,
    };
}   