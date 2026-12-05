import {
    Body,
    Controller,
    HttpCode,
    Post,
    UnauthorizedException,
} from '@nestjs/common';
import { Public, TokenService } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import { CredentialsService } from './credentials.service.js';
import { loginSchema, type LoginInput } from './staff.schemas.js';

@Controller('auth')
export class AuthController {
    constructor(
        private readonly credentials: CredentialsService,
        private readonly tokens: TokenService,
    ) { }

    @Public()
    @Post('token')
    @HttpCode(200)
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    async token(@Body({ schema: loginSchema }) input: LoginInput) {
        const user = await this.credentials.verify(
            input.username,
            input.password,
        );
        if (!user) throw new UnauthorizedException('Invalid credentials');

        return this.tokens.issue(user.id, { method: 'password' });
    }
}