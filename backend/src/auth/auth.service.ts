import { ApplicationError } from '@/common/errors/application.error';
import { Inject, Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { AppConfig } from '@/config/app-config.service';
import { TokenService } from '@/auth/token.service';
import { USER_REPOSITORY, UserRepository } from '@/db/control-plane/control-plane.ports';
import { AuthApplication, AuthUser } from '@/auth/auth-service.port';

@Injectable()
export class AuthService implements AuthApplication {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    private readonly tokens: TokenService,
    private readonly config: AppConfig,
  ) {}

  publicConfig(): { signupEnabled: boolean } {
    return { signupEnabled: this.config.allowSignup };
  }

  async signup(email: string, password: string): Promise<{ token: string; user: AuthUser }> {
    // Before the lookup, so a closed server does not reveal which addresses have accounts.
    if (!this.config.allowSignup) throw ApplicationError.forbidden('New accounts are turned off on this server');
    const normalizedEmail = email.trim().toLowerCase();
    if (await this.users.findByEmail(normalizedEmail)) throw ApplicationError.badRequest('Email already registered');

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await this.users.createUser(normalizedEmail, passwordHash);

    return { token: this.tokens.issue({ userId: user.id, email: user.email, sessionVersion: 0 }), user };
  }

  async login(email: string, password: string): Promise<{ token: string; user: AuthUser }> {
    const normalizedEmail = email.trim().toLowerCase();
    const row = await this.users.findByEmail(normalizedEmail);
    if (!row) throw ApplicationError.unauthorized('Invalid email or password');
    const valid = await bcrypt.compare(password, row.passwordHash);
    if (!valid) throw ApplicationError.unauthorized('Invalid email or password');
    const user = { id: row.id, email: row.email };
    const { sessionVersion } = row;
    return { token: this.tokens.issue({ userId: user.id, email: user.email, sessionVersion }), user };
  }

  async changePassword(
    user: { userId: string; email: string },
    current: string,
    next: string,
  ): Promise<{ token: string }> {
    const row = await this.users.findByEmail(user.email);
    if (!row || row.id !== user.userId) throw ApplicationError.unauthorized();
    // Not `unauthorized`: the session is fine, and clients drop it on that code.
    if (!(await bcrypt.compare(current, row.passwordHash))) {
      throw ApplicationError.badRequest('Current password is incorrect');
    }
    const sessionVersion = await this.users.changePassword(row.id, row.passwordHash, await bcrypt.hash(next, 10));
    if (sessionVersion === null) throw ApplicationError.conflict('The password was just changed elsewhere');
    return { token: this.tokens.issue({ userId: row.id, email: row.email, sessionVersion }) };
  }

  async logoutEverywhere(userId: string): Promise<void> {
    await this.users.endSessions(userId);
  }

  async me(userId: string): Promise<AuthUser> {
    const user = await this.users.findById(userId);
    if (!user) throw ApplicationError.unauthorized();
    return user;
  }

}
