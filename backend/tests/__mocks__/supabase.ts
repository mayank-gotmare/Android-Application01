import { jest } from '@jest/globals';

/**
 * Shared singleton Supabase mock so every Jest suite in the same worker
 * references the exact same mock functions that `auth.controller.ts` binds to.
 */
export const supabaseMock = {
  auth: {
    admin: {
      createUser: jest
        .fn<() => Promise<{ data: { user: { id: string } | null }; error: any }>>()
        .mockResolvedValue({ data: { user: { id: 'test-uuid' } }, error: null }),
      deleteUser: jest
        .fn<() => Promise<{ data: any; error: null }>>()
        .mockResolvedValue({ data: {}, error: null }),
    },
    signInWithPassword: jest
      .fn<() => Promise<{ data: { user: { id: string }; session: { access_token: string } }; error: null }>>()
      .mockResolvedValue({
        data: {
          user: { id: 'test-uuid' },
          session: { access_token: 'fake-token' },
        },
        error: null,
      }),
    getUser: jest
      .fn<() => Promise<{ data: { user: { id: string } | null }; error: any }>>()
      .mockImplementation(async (token?: string) => {
        if (token === 'fake-admin-token') {
          return { data: { user: { id: 'admin-user-id' } }, error: null };
        }
        if (token === 'fake-delivery-token') {
          return { data: { user: { id: 'delivery-user-id' } }, error: null };
        }
        return { data: { user: null }, error: { message: 'Invalid token' } as any };
      }),
  },
};

export const resetSupabaseAdminMock = () => {
  supabaseMock.auth.admin.createUser.mockReset().mockResolvedValue({
    data: { user: { id: 'test-uuid' } },
    error: null,
  });
  supabaseMock.auth.admin.deleteUser.mockReset().mockResolvedValue({
    data: {},
    error: null,
  });
};
