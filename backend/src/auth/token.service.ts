import { ApplicationError } from '@/common/errors/application.error';
import { Injectable } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { AppConfig } from '@/config/app-config.service';
import { RequestPrincipal } from '@/common/http/authed-request';

export interface AuthTokenPayload extends RequestPrincipal {
  sessionVersion: number;
}

@Injectable()
export class TokenService {
  constructor(private readonly config: AppConfig) {}

  issue(payload: AuthTokenPayload): string {
    return jwt.sign(payload, this.config.jwtSecret, { expiresIn: this.config.jwtExpiresIn as jwt.SignOptions['expiresIn'] });
  }

  verify(token: string): AuthTokenPayload {
    try {
      const payload = jwt.verify(token, this.config.jwtSecret) as RequestPrincipal & Partial<AuthTokenPayload>;
      // Tokens issued before sessions had versions carry none, and belong to version 0.
      return { userId: payload.userId, email: payload.email, sessionVersion: payload.sessionVersion ?? 0 };
    } catch {
      throw ApplicationError.unauthorized('Invalid or expired token');
    }
  }
}
