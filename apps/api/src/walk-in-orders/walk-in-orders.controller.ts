import { Body, Controller, Header, Post } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import { WalkInOrdersService } from './walk-in-orders.service.js';
import {
    submitWalkInOrderSchema,
    trackWalkInOrderSchema,
    type SubmitWalkInOrderInput,
    type TrackWalkInOrderInput,
} from './walk-in-orders.schemas.js';

@Public()
@Controller('walk-in/orders')
export class WalkInOrdersController {
    constructor(private readonly orders: WalkInOrdersService) { }

    @Post()
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    submit(
        @Body({ schema: submitWalkInOrderSchema })
        input: SubmitWalkInOrderInput,
    ) {
        return this.orders.submit(input);
    }

    @Post('track')
    @Header('Cache-Control','no-store')
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    track(
        @Body({ schema: trackWalkInOrderSchema })
        input: TrackWalkInOrderInput,
    ) {
        return this.orders.track(input);
    }

    @Post('cancel')
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    cancel(
        @Body({ schema: trackWalkInOrderSchema })
        input: TrackWalkInOrderInput,
    ) {
        return this.orders.cancel(input);
    }
}
