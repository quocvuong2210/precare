const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const apiSource = ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../src/services/api.ts'), 'utf8'),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }
).outputText;

function setup({
  initialSecure = [],
  initialAsync = [],
  beforeSecureWrite,
  fetchImpl,
} = {}) {
  const secureStored = new Map(initialSecure);
  const asyncStored = new Map(initialAsync);
  const requests = [];

  const storage = {
    getItem: async (key) => asyncStored.get(key) ?? null,
    setItem: async (key, value) => {
      asyncStored.set(key, value);
    },
    removeItem: async (key) => {
      asyncStored.delete(key);
    },
    multiRemove: async (keys) => {
      keys.forEach((key) => asyncStored.delete(key));
    },
  };

  const secureStore = {
    getItemAsync: async (key) => secureStored.get(key) ?? null,
    setItemAsync: async (key, value) => {
      if (beforeSecureWrite) await beforeSecureWrite(key, value);
      secureStored.set(key, value);
    },
    deleteItemAsync: async (key) => {
      secureStored.delete(key);
    },
  };

  const context = {
    exports: {},
    AbortController,
    setTimeout,
    clearTimeout,
    URLSearchParams,
    console,
    require: (name) => {
      if (name === 'react-native') return { Platform: { OS: 'android' } };
      if (name === 'expo-secure-store') return secureStore;
      return storage;
    },
    fetch: async (url, options = {}) => {
      requests.push({ url, options });
      return fetchImpl(url, options);
    },
  };

  vm.runInNewContext(apiSource, context);
  return { api: context.exports, secureStored, asyncStored, requests };
}

function jsonResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(body),
    json: async () => body,
  };
}

test('sendOtp rejects malformed registration emails and submits a normalized valid address', async () => {
  const { api, requests } = setup({ fetchImpl: async () => jsonResponse(200, { status: 'success', retry_after: 60 }) });
  const invalidEmails = [
    '', 'ten', 'ten@@example.com', 'ten @example.com', '.ten@example.com',
    'ten..mot@example.com', 'ten@example', 'ten@example..com', 'ten@-example.com',
    'ten@example_.com', 'ten@example.123', `${'a'.repeat(65)}@example.com`,
  ];
  for (const email of invalidEmails) await assert.rejects(api.sendOtp(email), /Email không hợp lệ/);
  assert.equal(requests.length, 0);

  const result = await api.sendOtp('  Ten.Mot+Mobile@Mail.Example.com  ');
  assert.equal(result.retry_after, 60);
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /\/auth\/send-otp$/);
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    email: 'ten.mot+mobile@mail.example.com', role: 'pregnant_woman',
  });
});

test('register validates account details before sending and preserves the leading phone zero', async () => {
  const { api, requests } = setup({ fetchImpl: async () => jsonResponse(201, { success: true }) });
  const user = {
    email: '  New@Example.com  ', full_name: '  Test User  ', role: 'pregnant_woman',
    phone_number: '  0901234567  ', password: 'SyntheticPassword123!',
  };

  for (const phone_number of ['', '090123456', '09012345678', '090123456x']) {
    await assert.rejects(api.register({ ...user, phone_number }, 'otp-test'), /đúng 10 chữ số/);
  }
  await assert.rejects(api.register({ ...user, full_name: ' A ' }, 'otp-test'), /2 đến 150/);
  await assert.rejects(api.register({ ...user, email: 'invalid-email' }, 'otp-test'), /Email không hợp lệ/);
  assert.equal(requests.length, 0);

  await api.register(user, 'otp-test');
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /\/auth\/register\?verification_token=otp-test$/);
  assert.deepEqual(JSON.parse(requests[0].options.body), {
    ...user, email: 'new@example.com', full_name: 'Test User', phone_number: '0901234567',
  });
});

test('login stores tokens in SecureStore, never saves password, and Remember Me stores only email & flag', async () => {
  const { api, secureStored, asyncStored } = setup({
    fetchImpl: async (url) => {
      if (url.endsWith('/auth/login')) {
        return jsonResponse(200, {
          access_token: 'jwt-access-1',
          refresh_token: 'jwt-refresh-1',
          token_type: 'bearer',
        });
      }
      if (url.endsWith('/auth/me')) {
        return jsonResponse(200, {
          id: 'user-1',
          email: 'mother@example.com',
          full_name: 'Nguyễn Thị Hoa',
          role: 'pregnant_woman',
          phone_number: '0901234567',
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  await api.login('Mother@Example.com ', 'SecretPass123!');
  await api.saveRememberMePreference(true, 'Mother@Example.com ');

  assert.equal(secureStored.get('precare_access_token'), 'jwt-access-1');
  assert.equal(secureStored.get('precare_refresh_token'), 'jwt-refresh-1');
  assert.equal(secureStored.get('precare_remembered_email'), 'Mother@Example.com');
  assert.equal(secureStored.get('precare_remember_me'), 'true');
  assert.equal(asyncStored.has('precare_access_token'), false);
  assert.equal(asyncStored.has('precare_refresh_token'), false);

  for (const [, val] of [...secureStored.entries(), ...asyncStored.entries()]) {
    assert.equal(String(val).includes('SecretPass123!'), false);
  }
});

test('verifySessionWithBackend rejects auto-login when Remember Me is off and clears leftover tokens', async () => {
  const { api, secureStored, requests } = setup({
    initialSecure: [
      ['precare_access_token', 'stale-token'],
      ['precare_refresh_token', 'stale-refresh'],
    ],
    fetchImpl: async () => jsonResponse(200, {}),
  });

  const result = await api.verifySessionWithBackend({ requireRememberMe: true });
  assert.equal(result.status, 'unauthenticated');
  assert.equal(result.reason, 'no_remember');
  assert.equal(requests.length, 0);
  assert.equal(secureStored.has('precare_access_token'), false);
  assert.equal(secureStored.has('precare_refresh_token'), false);
});

test('verifySessionWithBackend verifies token with backend and routes to Main when profile exists', async () => {
  const { api, requests } = setup({
    initialSecure: [
      ['precare_remember_me', 'true'],
      ['precare_remembered_email', 'mother@example.com'],
      ['precare_access_token', 'valid-access'],
    ],
    fetchImpl: async (url) => {
      if (url.endsWith('/auth/me')) {
        return jsonResponse(200, {
          id: 'user-1',
          email: 'mother@example.com',
          full_name: 'Nguyễn Thị Hoa',
          role: 'pregnant_woman',
          phone_number: '0901234567',
        });
      }
      if (url.endsWith('/pregnancy-profiles/active')) {
        return jsonResponse(200, {
          success: true,
          data: { id: 'profile-uuid-1' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const result = await api.verifySessionWithBackend({ requireRememberMe: true });
  assert.equal(result.status, 'authenticated');
  assert.equal(result.destination, 'Main');
  assert.equal(result.accessToken, 'valid-access');
  assert.equal(requests[0].url.endsWith('/auth/me'), true);
  assert.equal(requests[0].options.headers.Authorization, 'Bearer valid-access');
});

test('verifySessionWithBackend refreshes expired token (403 from deps.py) and rotates tokens in SecureStore', async () => {
  let meAttempts = 0;
  const { api, secureStored } = setup({
    initialSecure: [
      ['precare_remember_me', 'true'],
      ['precare_remembered_email', 'mother@example.com'],
      ['precare_access_token', 'expired-access'],
      ['precare_refresh_token', 'old-refresh'],
    ],
    fetchImpl: async (url, options) => {
      if (url.endsWith('/auth/me')) {
        meAttempts += 1;
        if (meAttempts === 1) {
          return jsonResponse(403, { detail: 'Could not validate credentials' });
        }
        assert.equal(options.headers.Authorization, 'Bearer rotated-access');
        return jsonResponse(200, {
          id: 'user-1',
          email: 'mother@example.com',
          full_name: 'Nguyễn Thị Hoa',
          role: 'pregnant_woman',
          phone_number: '0901234567',
        });
      }
      if (url.endsWith('/auth/refresh')) {
        assert.deepEqual(JSON.parse(options.body), { refresh_token: 'old-refresh' });
        return jsonResponse(200, {
          success: true,
          data: {
            access_token: 'rotated-access',
            refresh_token: 'rotated-refresh',
            token_type: 'Bearer',
            expires_in: 1800,
          },
        });
      }
      if (url.endsWith('/pregnancy-profiles/active')) {
        return jsonResponse(404, { detail: 'Not found' });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const result = await api.verifySessionWithBackend({ requireRememberMe: true });
  assert.equal(result.status, 'authenticated');
  assert.equal(result.destination, 'PregnancySetup');
  assert.equal(secureStored.get('precare_access_token'), 'rotated-access');
  assert.equal(secureStored.get('precare_refresh_token'), 'rotated-refresh');
});

test('logout clears a token rotation started by an in-flight notification request', async () => {
  let releaseWrite;
  let notifyWriteStarted;
  const allowWrite = new Promise((resolve) => { releaseWrite = resolve; });
  const writeStarted = new Promise((resolve) => { notifyWriteStarted = resolve; });
  const { api, secureStored } = setup({
    initialSecure: [
      ['precare_access_token', 'expired-access'],
      ['precare_refresh_token', 'valid-refresh'],
    ],
    beforeSecureWrite: async (key) => {
      if (key !== 'precare_refresh_token') return;
      notifyWriteStarted();
      await allowWrite;
    },
    fetchImpl: async (url) => {
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(200, { access_token: 'renewed-access', refresh_token: 'rotated-refresh' });
      }
      if (url.endsWith('/auth/logout')) return jsonResponse(200, {});
      return jsonResponse(403, {});
    },
  });

  const request = api.requestAuthenticatedJson('/notifications');
  const cancelled = assert.rejects(request, /Session unavailable/);
  await writeStarted;
  const logout = api.logout();
  releaseWrite();
  await Promise.all([cancelled, logout]);

  assert.equal(secureStored.has('precare_access_token'), false);
  assert.equal(secureStored.has('precare_refresh_token'), false);
});

test('verifySessionWithBackend clears invalid tokens while keeping remembered email when backend rejects token', async () => {
  const { api, secureStored } = setup({
    initialSecure: [
      ['precare_remember_me', 'true'],
      ['precare_remembered_email', 'mother@example.com'],
      ['precare_access_token', 'bad-access'],
    ],
    fetchImpl: async (url) => {
      if (url.endsWith('/auth/me')) {
        return jsonResponse(403, { detail: 'Could not validate credentials' });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const result = await api.verifySessionWithBackend({ requireRememberMe: true });
  assert.equal(result.status, 'unauthenticated');
  assert.equal(result.reason, 'invalid_token');
  assert.equal(result.rememberedEmail, 'mother@example.com');
  assert.equal(secureStored.has('precare_access_token'), false);
  assert.equal(secureStored.has('precare_remember_me'), false);
  assert.equal(secureStored.get('precare_remembered_email'), 'mother@example.com');
});

test('verifySessionWithBackend never enters Home when backend is offline', async () => {
  const { api, secureStored } = setup({
    initialSecure: [
      ['precare_remember_me', 'true'],
      ['precare_remembered_email', 'mother@example.com'],
      ['precare_access_token', 'cached-access'],
    ],
    fetchImpl: async () => {
      throw new Error('Network request failed');
    },
  });

  const result = await api.verifySessionWithBackend({ requireRememberMe: true });
  assert.equal(result.status, 'unauthenticated');
  assert.equal(result.reason, 'network_error');
  assert.equal(result.rememberedEmail, 'mother@example.com');
  assert.equal(api.currentAccessToken, '');
  assert.equal(secureStored.get('precare_remembered_email'), 'mother@example.com');
});

test('after logout, email remains saved for LoginScreen while startup will not auto-enter Home', async () => {
  const { api, secureStored } = setup({
    initialSecure: [
      ['precare_remember_me', 'true'],
      ['precare_remembered_email', 'mother@example.com'],
      ['precare_access_token', 'valid-access'],
      ['precare_refresh_token', 'valid-refresh'],
    ],
    fetchImpl: async () => jsonResponse(200, { success: true }),
  });

  await api.logout();
  const state = await api.loadRememberedLoginState();
  assert.equal(state.rememberedEmail, 'mother@example.com');
  assert.equal(state.rememberMeEnabled, false);
  assert.equal(state.hasStoredToken, false);
  assert.equal(secureStored.has('precare_access_token'), false);
  assert.equal(secureStored.has('precare_refresh_token'), false);

  const check = await api.verifySessionWithBackend({ requireRememberMe: true });
  assert.equal(check.status, 'unauthenticated');
  assert.equal(check.reason, 'no_remember');
  assert.equal(check.rememberedEmail, 'mother@example.com');
});

test('notification list and read actions reuse one refresh when the access token expires', async () => {
  const { api, requests, secureStored } = setup({
    initialSecure: [
      ['precare_access_token', 'expired-access'],
      ['precare_refresh_token', 'valid-refresh'],
    ],
    fetchImpl: async (url, options) => {
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(200, { access_token: 'renewed-access', refresh_token: 'rotated-refresh' });
      }
      if (options.headers.Authorization !== 'Bearer renewed-access') return jsonResponse(403, {});
      if (url.endsWith('/notifications?limit=1&offset=0')) {
        assert.equal(options.method, 'GET');
        return jsonResponse(200, { items: [{ id: 'example-id' }], total: 2, unread_count: 2 });
      }
      if (url.endsWith('/notifications/example-id/read')) {
        assert.equal(options.method, 'PATCH');
        return jsonResponse(200, { id: 'example-id', is_read: true });
      }
      assert.equal(url.endsWith('/notifications/read-all'), true);
      assert.equal(options.method, 'PATCH');
      return jsonResponse(200, { marked_count: 1 });
    },
  });
  const serviceSource = ts.transpileModule(
    fs.readFileSync(path.join(__dirname, '../src/services/notification.service.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText;
  const serviceContext = {
    exports: {},
    require: (name) => {
      assert.equal(name, './api');
      return api;
    },
  };
  vm.runInNewContext(serviceSource, serviceContext);
  const notifications = serviceContext.exports;

  const [list, item] = await Promise.all([
    notifications.fetchNotifications(1),
    notifications.markNotificationRead('example-id'),
  ]);

  assert.equal(list.unread_count, 2);
  assert.equal(item.is_read, true);
  assert.equal((await notifications.markAllNotificationsRead()).marked_count, 1);
  assert.equal(requests.filter(({ url }) => url.endsWith('/auth/refresh')).length, 1);
  assert.equal(secureStored.get('precare_refresh_token'), 'rotated-refresh');
});
