import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { HotelController } from './hotel.controller.js';
import { HotelService } from './hotel.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [HotelController],
    providers: [HotelService],
})
export class HotelModule { }