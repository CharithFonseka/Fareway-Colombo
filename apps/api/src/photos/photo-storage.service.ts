import {
    BadRequestException,
    Injectable,
    OnModuleDestroy,
    ServiceUnavailableException,
} from '@nestjs/common';
import {
    GetObjectCommand,
    HeadObjectCommand,
    PutObjectCommand,
    S3Client,
} from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

export const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function photoContentType(buffer: Buffer): 'image/jpeg' | 'image/png' {
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return 'image/jpeg';
    }
    if (buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
        return 'image/png';
    }
    throw new BadRequestException('Only JPEG and PNG photos are supported');
}

function assertSize(size: number) {
    if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_PHOTO_SIZE) {
        throw new BadRequestException('Invalid photo size');
    }
}

function assertItemKey(orderId: string, itemId: string, key: string) {
    const prefix = `laundry-photos/${orderId}/${itemId}/`;
    if (!UUID.test(orderId) || !UUID.test(itemId) || !key.startsWith(prefix) || !UUID.test(key.slice(prefix.length))) {
        throw new BadRequestException('Photo does not belong to this order item');
    }
}

@Injectable()
export class PhotoStorageService implements OnModuleDestroy {
    private client?: S3Client;

    private localPath(orderId:string,itemId:string,key:string): string|null {
        const location=process.env.LAUNDRY_PHOTO_LOCAL_DIR?.trim();
        if (!location || process.env.LAUNDRY_PHOTO_BUCKET?.trim()) return null;
        if (process.env.NODE_ENV==='production') throw new ServiceUnavailableException('Local photo storage is development-only');
        assertItemKey(orderId,itemId,key);
        const root=resolve(location);
        const file=resolve(root,key);
        if (!file.startsWith(root+sep)) throw new BadRequestException('Invalid photo key');
        return file;
    }

    private async readLocal(file:string) {
        try {
            const info=await stat(file);
            if(!info.isFile()) throw new BadRequestException('Invalid stored photo');
            assertSize(info.size);
            const buffer=await readFile(file);
            assertSize(buffer.length);
            return {buffer,contentType:photoContentType(buffer)};
        } catch(error) {
            if (error instanceof BadRequestException) throw error;
            if ((error as NodeJS.ErrnoException).code==='ENOENT') throw new BadRequestException('Stored photo not found');
            throw new ServiceUnavailableException('Local photo storage could not read the evidence');
        }
    }

    private bucket() {
        const bucket = process.env.LAUNDRY_PHOTO_BUCKET?.trim();
        if (!bucket) {
            throw new ServiceUnavailableException('Photo storage is not configured');
        }
        return bucket;
    }

    private storageClient() {
        if (!this.client) {
            const endpoint = process.env.LAUNDRY_PHOTO_ENDPOINT?.trim();
            const accessKeyId = process.env.LAUNDRY_PHOTO_ACCESS_KEY_ID;
            const secretAccessKey = process.env.LAUNDRY_PHOTO_SECRET_ACCESS_KEY;
            if ((accessKeyId || secretAccessKey || endpoint) && !(accessKeyId && secretAccessKey)) {
                throw new ServiceUnavailableException('Photo storage credentials are not configured');
            }

            this.client = new S3Client({
                ...(endpoint ? {
                    endpoint,
                    region: process.env.LAUNDRY_PHOTO_REGION ?? 'auto',
                    forcePathStyle: true,
                } : {}),
                ...(accessKeyId && secretAccessKey ? {
                    credentials: { accessKeyId, secretAccessKey },
                } : {}),
                requestChecksumCalculation: 'WHEN_REQUIRED',
                responseChecksumValidation: 'WHEN_REQUIRED',
            });
        }
        return this.client;
    }

    onModuleDestroy() {
        this.client?.destroy();
    }

    async upload(orderId: string, itemId: string, buffer: Buffer) {
        assertSize(buffer.length);
        const contentType = photoContentType(buffer);
        const key = `laundry-photos/${orderId}/${itemId}/${randomUUID()}`;
        assertItemKey(orderId,itemId,key);
        const local=this.localPath(orderId,itemId,key);
        if(local) {
            try {
                await mkdir(dirname(local),{recursive:true});
                await writeFile(local,buffer,{flag:'wx',mode:0o600});
            } catch { throw new ServiceUnavailableException('Photo upload failed'); }
            return {photoObjectKey:key};
        }
        const bucket = this.bucket();
        const client = this.storageClient();

        try {
            await client.send(new PutObjectCommand({
                Bucket: bucket,
                Key: key,
                Body: buffer,
                ContentType: contentType,
                ContentLength: buffer.length,
            }));
        } catch {
            throw new ServiceUnavailableException('Photo upload failed');
        }

        return { photoObjectKey: key };
    }

    async assertUploaded(orderId: string, itemId: string, key: string) {
        assertItemKey(orderId, itemId, key);
        const local=this.localPath(orderId,itemId,key);
        if(local) {await this.readLocal(local);return;}
        const bucket = this.bucket();
        const client = this.storageClient();

        try {
            const object = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
            assertSize(object.ContentLength ?? 0);
            if (!['image/jpeg', 'image/png'].includes(object.ContentType ?? '')) {
                throw new BadRequestException('Invalid stored photo');
            }
        } catch (error) {
            if (error instanceof BadRequestException) throw error;
            const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
            if (status === 404) {
                throw new BadRequestException('Required photo could not be verified');
            }
            throw new ServiceUnavailableException('Photo storage could not verify the upload');
        }
    }

    async download(orderId: string, itemId: string, key: string) {
        assertItemKey(orderId, itemId, key);
        const local=this.localPath(orderId,itemId,key);
        if(local) return this.readLocal(local);
        const bucket = this.bucket();
        const client = this.storageClient();
        try {
            const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
            if (!result.Body) throw new BadRequestException('Invalid stored photo');
            if (!result.ContentLength || result.ContentLength > MAX_PHOTO_SIZE) {
                // Release the response stream without buffering an oversized object.
                if ('destroy' in result.Body) result.Body.destroy();
                throw new BadRequestException('Invalid stored photo');
            }
            const buffer = Buffer.from(await result.Body.transformToByteArray());
            assertSize(buffer.length);
            return { buffer, contentType: photoContentType(buffer) };
        } catch (error) {
            if (error instanceof BadRequestException) throw error;
            const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
            if (status === 404) throw new BadRequestException('Stored photo not found');
            throw new ServiceUnavailableException('Photo download failed');
        }
    }
}
