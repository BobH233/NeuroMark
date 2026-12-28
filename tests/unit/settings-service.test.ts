import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsService } from '../../src/main/services/settingsService';

const { createMock, openAICtorMock } = vi.hoisted(() => ({
  createMock: vi.fn(),
  openAICtorMock: vi.fn(),
}));

vi.mock('openai', () => ({
  default: class MockOpenAI {
    chat = { completions: { create: createMock } };
    constructor(options: unknown) {
      openAICtorMock(options);
    }
  },
}));

vi.mock('@main/database/client', () => ({
  getDatabase: vi.fn(() => {
    throw new Error('unexpected database access in testConnection');
  }),
}));

vi.mock('@main/services/llmUsageService', () => ({
  LlmUsageService: class {},
  normalizeLlmUsage: vi.fn(() => null),
}));

vi.mock('@main/services/llmRequestLogger', () => ({
  logLlmRequest: vi.fn(),
  logLlmResult: vi.fn(),
  logLlmProgress: vi.fn(),
}));

const payload = {
  baseUrl: 'https://api.kimi.com/coding/v1',
  model: 'k3.2-flash',
  apiKey: 'sk-test-placeholder',
  timeoutMs: 180000,
  reasoningEffort: 'medium' as const,
  answerGenerationTemperature: 1,
  gradingTemperature: 1,
};

describe('SettingsService.testConnection', () => {
  beforeEach(() => {
    createMock.mockReset();
    openAICtorMock.mockClear();
  });

  it('omits temperature on streaming connection test so fixed-temperature models accept it', async () => {
    createMock.mockResolvedValueOnce(
      (async function* () {
        yield { choices: [{ delta: { content: 'ok' } }] };
      })(),
    );

    const result = await new SettingsService().testConnection(payload);

    expect(result.success).toBe(true);
    expect(createMock).toHaveBeenCalledTimes(1);
    const body = createMock.mock.calls[0][0];
    expect(body).toMatchObject({ model: 'k3.2-flash', stream: true });
    expect('temperature' in body).toBe(false);
  });

  it('omits temperature on non-stream fallback as well', async () => {
    createMock
      .mockRejectedValueOnce(new Error('stream not supported by backend'))
      .mockResolvedValueOnce({
        choices: [{ message: { content: 'ok' } }],
        usage: undefined,
      });

    const result = await new SettingsService().testConnection(payload);

    expect(result.success).toBe(true);
    expect(createMock).toHaveBeenCalledTimes(2);
    for (const call of createMock.mock.calls) {
      expect('temperature' in call[0]).toBe(false);
    }
    expect(createMock.mock.calls[1][0].stream).toBeUndefined();
  });
});
