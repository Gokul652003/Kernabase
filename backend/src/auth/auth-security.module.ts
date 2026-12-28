import { Module } from '@nestjs/common';
import { ConfigModule } from '@/config/config.module';
import { ControlPlaneModule } from '@/db/control-plane/control-plane.module';
import { AuthGuard } from '@/auth/auth.guard';
import { TokenService } from '@/auth/token.service';

@Module({
  imports: [ConfigModule, ControlPlaneModule],
  providers: [TokenService, AuthGuard],
  // Re-exported because a guard is built inside whichever module uses it.
  exports: [TokenService, AuthGuard, ControlPlaneModule],
})
export class AuthSecurityModule {}
