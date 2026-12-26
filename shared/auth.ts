export type User = { id: string; name: string; email: string; role: 'fan' | 'admin' };
export type AuthResponse = { token: string; user: User };
