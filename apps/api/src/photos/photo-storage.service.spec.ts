import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { MAX_PHOTO_SIZE, PhotoStorageService } from './photo-storage.service.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

const orderId = '11111111-1111-4111-8111-111111111111';
const itemId = '22222222-2222-4222-8222-222222222222';
const key = `laundry-photos/${orderId}/${itemId}/33333333-3333-4333-8333-333333333333`;
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

type PhotoCommand = PutObjectCommand | HeadObjectCommand | GetObjectCommand;
type PhotoResponse = {
    ContentType?: string;
    ContentLength?: number;
    Body?: { transformToByteArray: () => Promise<Uint8Array> };
};

function spyOnPhotoSend() {
    // The service uses the promise overload of S3Client.send exclusively.
    const prototype = S3Client.prototype as unknown as {
        send(command: PhotoCommand): Promise<PhotoResponse>;
    };
    return vi.spyOn(prototype, 'send');
}

describe('private photo storage', () => {
    let service: PhotoStorageService;

    beforeEach(() => {
        vi.stubEnv('LAUNDRY_PHOTO_BUCKET', 'private-photos-test');
        vi.stubEnv('LAUNDRY_PHOTO_ENDPOINT', '');
        vi.stubEnv('LAUNDRY_PHOTO_ACCESS_KEY_ID', '');
        vi.stubEnv('LAUNDRY_PHOTO_SECRET_ACCESS_KEY', '');
        vi.stubEnv('LAUNDRY_PHOTO_LOCAL_DIR','');
        service = new PhotoStorageService();
    });

    afterEach(() => {
        service.onModuleDestroy();
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
    });

    it('rejects empty, oversized and unsupported uploads before contacting storage', async () => {
        const send = spyOnPhotoSend();
        for (const bytes of [Buffer.alloc(0), Buffer.alloc(MAX_PHOTO_SIZE + 1), Buffer.from('not an image')]) {
            await expect(service.upload(orderId, itemId, bytes)).rejects.toThrow(BadRequestException);
        }
        expect(send).not.toHaveBeenCalled();
    });

    it('uploads with an item-specific private storage key and detected content type', async () => {
        const send = spyOnPhotoSend().mockResolvedValue({});
        const uploaded = await service.upload(orderId, itemId, jpeg);
        expect(uploaded.photoObjectKey).toMatch(new RegExp(`^laundry-photos/${orderId}/${itemId}/[0-9a-f-]{36}$`));
        const command = send.mock.calls[0][0] as PutObjectCommand;
        expect(command).toBeInstanceOf(PutObjectCommand);
        expect(command.input).toMatchObject({
            Bucket: 'private-photos-test', Key: uploaded.photoObjectKey,
            ContentType: 'image/jpeg', Body: jpeg,
        });
        expect(command.input.ACL).toBeUndefined();
    });

    it('rejects unrelated or malformed item keys before contacting storage', async () => {
        const send = spyOnPhotoSend();
        await expect(service.assertUploaded(orderId, 'different-item', key)).rejects.toThrow(BadRequestException);
        await expect(service.download(orderId, itemId, `${key}/extra`)).rejects.toThrow(BadRequestException);
        expect(send).not.toHaveBeenCalled();
    });

    it('requires a stored photo to exist with a supported type and size', async () => {
        const send = spyOnPhotoSend()
            .mockResolvedValueOnce({ ContentType: 'image/jpeg', ContentLength: jpeg.length })
            .mockResolvedValueOnce({ ContentType: 'text/html', ContentLength: jpeg.length })
            .mockRejectedValueOnce({ $metadata: { httpStatusCode: 404 } });
        await expect(service.assertUploaded(orderId, itemId, key)).resolves.toBeUndefined();
        expect(send.mock.calls[0][0]).toBeInstanceOf(HeadObjectCommand);
        await expect(service.assertUploaded(orderId, itemId, key)).rejects.toThrow(BadRequestException);
        await expect(service.assertUploaded(orderId, itemId, key)).rejects.toThrow(BadRequestException);
    });

    it('reports absent storage configuration without contacting a provider', async () => {
        vi.stubEnv('LAUNDRY_PHOTO_BUCKET', '');
        const send = spyOnPhotoSend();
        await expect(service.upload(orderId, itemId, jpeg)).rejects.toThrow(ServiceUnavailableException);
        expect(send).not.toHaveBeenCalled();
    });

    it('downloads the exact item photo and determines its type from the actual bytes', async () => {
        const send = spyOnPhotoSend().mockResolvedValue({
            ContentLength: jpeg.length,
            Body: { transformToByteArray: vi.fn().mockResolvedValue(jpeg) },
        });
        const result = await service.download(orderId, itemId, key);
        expect(send.mock.calls[0][0]).toBeInstanceOf(GetObjectCommand);
        expect(result).toEqual({ buffer: jpeg, contentType: 'image/jpeg' });
    });

    it('persists private local development evidence and blocks production use',async()=>{
        const root=await mkdtemp(join(tmpdir(),'fareway-photo-test-'));
        try {
            vi.stubEnv('LAUNDRY_PHOTO_BUCKET','');
            vi.stubEnv('LAUNDRY_PHOTO_LOCAL_DIR',root);
            vi.stubEnv('NODE_ENV','development');
            const send=spyOnPhotoSend();
            const uploaded=await service.upload(orderId,itemId,jpeg);
            await expect(service.assertUploaded(orderId,itemId,uploaded.photoObjectKey)).resolves.toBeUndefined();
            await expect(service.download(orderId,itemId,uploaded.photoObjectKey)).resolves.toEqual({buffer:jpeg,contentType:'image/jpeg'});
            await expect(service.assertUploaded(orderId,itemId,key)).rejects.toBeInstanceOf(BadRequestException);
            await expect(service.download(orderId,'22222222-2222-4222-8222-222222222223',uploaded.photoObjectKey)).rejects.toBeInstanceOf(BadRequestException);
            vi.stubEnv('NODE_ENV','production');
            await expect(service.download(orderId,itemId,uploaded.photoObjectKey)).rejects.toBeInstanceOf(ServiceUnavailableException);
            expect(send).not.toHaveBeenCalled();
        } finally {
            if(resolve(root).startsWith(resolve(tmpdir())+sep)) await rm(root,{recursive:true,force:true});
        }
    });
});
