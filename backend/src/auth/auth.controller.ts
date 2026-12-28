import { Body, Controller, Get, HttpCode, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, AuthedRequest } from '@/auth/auth.guard';
import { SignupDto } from '@/auth/dto/signup.dto';
import { ChangePasswordDto } from '@/auth/dto/change-password.dto';
import { LoginDto } from '@/auth/dto/login.dto';
import { AUTH_APPLICATION, AuthApplication } from '@/auth/auth-service.port';

@Controller('auth')
export class AuthController {
  constructor(@Inject(AUTH_APPLICATION) private readonly auth: AuthApplication) {}

  @Get('config')
  config() {
    return this.auth.publicConfig();
  }

  @Post('signup')
  signup(@Body() dto: SignupDto) {
    return this.auth.signup(dto.email, dto.password);
  }

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.email, dto.password);
  }

  @UseGuards(AuthGuard)
  @Post('password')
  @HttpCode(200)
  changePassword(@Req() req: AuthedRequest, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(req.user!, dto.currentPassword, dto.newPassword);
  }

  @UseGuards(AuthGuard)
  @Post('logout-all')
  @HttpCode(204)
  logoutEverywhere(@Req() req: AuthedRequest): Promise<void> {
    return this.auth.logoutEverywhere(req.user!.userId);
  }

  @UseGuards(AuthGuard)
  @Get('me')
  me(@Req() req: AuthedRequest) {
    return this.auth.me(req.user!.userId);
  }
}
