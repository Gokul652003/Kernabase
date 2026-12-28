import { ApplicationError } from '@/common/errors/application.error';
import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { TokenService } from '@/auth/token.service';
import { USER_REPOSITORY, UserRepository } from '@/db/control-plane/control-plane.ports';
import { AuthedRequest } from '@/common/http/authed-request';

export type { AuthedRequest } from '@/common/http/authed-request';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers['authorization'];
    if (!header || !header.startsWith('Bearer ')) {
      throw ApplicationError.unauthorized('Missing authorization token');
    }
    const token = header.slice('Bearer '.length);
    const { userId, email, sessionVersion } = this.tokens.verify(token);
    // Read on every request, so a cancelled session stops at once rather than when it expires.
    if ((await this.users.sessionVersion(userId)) !== sessionVersion) {
      throw ApplicationError.unauthorized('Invalid or expired token');
    }
    req.user = { userId, email };
    return true;
  }
}
