import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator';
import { AuthService, UserPublic } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

// Stricter rate limit for auth routes: 10 req/min (global default is 100 req/min).
@Throttle({ global: { ttl: 60_000, limit: 10 } })
@Controller('auth')
@SkipTenant()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body() dto: RegisterDto,
  ): Promise<{ user: UserPublic }> {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ access_token: string; user: UserPublic }> {
    return this.authService.login(dto, res);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ access_token: string }> {
    const token: unknown = (req.cookies as Record<string, unknown>)?.['refresh_token'];
    if (typeof token !== 'string' || !token) {
      throw new UnauthorizedException('Refresh token not provided');
    }
    return this.authService.refresh(token, res);
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ message: string }> {
    const token: unknown = (req.cookies as Record<string, unknown>)?.['refresh_token'];
    const tokenStr = typeof token === 'string' ? token : '';
    await this.authService.logout(tokenStr, res);
    return { message: 'Logged out' };
  }
}
