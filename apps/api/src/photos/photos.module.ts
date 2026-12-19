import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { PhotoStorageService } from './photo-storage.service.js';
import { PhotosController } from './photos.controller.js';

@Module({
    imports: [DatabaseModule],
    controllers: [PhotosController],
    providers: [PhotoStorageService],
    exports: [PhotoStorageService],
})
export class PhotosModule {}
