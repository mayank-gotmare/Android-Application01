import { prismaMock } from './__mocks__/prisma.js';
import { supabaseMock } from './__mocks__/supabase.js';
import { jest } from '@jest/globals';

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = 'tastifyy-dev-only-jwt-secret-not-for-prod';
}

jest.unstable_mockModule('../src/utils/prisma.js', () => ({
  prisma: prismaMock,
}));

const jwksMockHandler = jest.fn(
  () => (_request: unknown, _token: unknown, done: (error: Error | null, secret?: string) => void) => {
    done(new Error('JWKS provider is not used in unit tests'));
  }
);

// Keep the JWT strategy importable on Node versions where Jest cannot synchronously load jose.
jest.unstable_mockModule('jwks-rsa', () => ({
  default: {
    passportJwtSecret: jwksMockHandler,
  },
}));

class MockOAuth2Client {
  async verifyIdToken() {
    throw new Error('Google verification is not used in unit tests');
  }
}

jest.unstable_mockModule('google-auth-library', () => ({
  OAuth2Client: MockOAuth2Client,
}));

// Also mock Supabase with a shared singleton reference across test files
jest.unstable_mockModule('../src/utils/supabase.js', () => ({
  supabase: supabaseMock,
  createSupabaseAuthClient: () => supabaseMock,
}));

const ioMock = {
  to: jest.fn().mockReturnThis(),
  emit: jest.fn(),
};
const initSocketMock = jest.fn();
const isSocketActiveMock = jest.fn().mockReturnValue(true);
const getIOMock = jest.fn().mockReturnValue(ioMock);

// Mock Socket.io
jest.unstable_mockModule('../src/socket.js', () => ({
  initSocket: initSocketMock,
  isSocketActive: isSocketActiveMock,
  getIO: getIOMock,
}));
