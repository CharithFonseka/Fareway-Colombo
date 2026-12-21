import {
    Body,
    Controller,
    Header,
    Param,
    ParseUUIDPipe,
    Post,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import { GuestOrdersService } from './guest-orders.service.js';
import {
    guestAccessSchema,
    submitGuestOrderSchema,
    type GuestAccessInput,
    type SubmitGuestOrderInput,
} from './guest-orders.schemas.js';

@Public()
@Controller('guest/orders')
export class GuestOrdersController {
    constructor(private readonly orders: GuestOrdersService) { }

    @Post()
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    submit(
        @Body({ schema: submitGuestOrderSchema })
        input: SubmitGuestOrderInput,
    ) {
        return this.orders.submit(input);
    }

    // POST keeps the stay code out of URLs and query-string logs.
    @Post('history')
    @Header('Cache-Control','no-store')
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    history(@Body({ schema: guestAccessSchema }) input: GuestAccessInput) {
        return this.orders.history(input);
    }

    @Post(':id/cancel')
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    cancel(
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: guestAccessSchema }) input: GuestAccessInput,
    ) {
        return this.orders.cancel(id, input);
    }
}
