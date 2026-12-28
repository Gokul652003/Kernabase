export const AUTH_APPLICATION = Symbol('AUTH_APPLICATION');

export interface AuthUser {
  id: string;
  email: string;
}

export interface AuthApplication {
  signup(email: string, password: string): Promise<{ token: string; user: AuthUser }>;
  login(email: string, password: string): Promise<{ token: string; user: AuthUser }>;
  /** What the login page needs to know before anyone has signed in. */
  publicConfig(): { signupEnabled: boolean };
  /** Ends every session and returns a token for the one that asked. */
  changePassword(user: { userId: string; email: string }, current: string, next: string): Promise<{ token: string }>;
  logoutEverywhere(userId: string): Promise<void>;
  me(userId: string): Promise<AuthUser>;
}
