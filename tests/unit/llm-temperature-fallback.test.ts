import { describe, expect, it, vi } from 'vitest';
import {
  createChatCompletionWithTemperatureFallback,
  isTemperatureConstraintError,
} from '../../src/main/services/llmStreamUtils';

describe('isTemperatureConstraintError', () => {
  it('matches Kimi fixed-temperature rejection', () => {
    const error = Object.assign(
      new Error('400 invalid temperature: only 1 is allowed for this model'),
      { status: 400 },
    );
    expect(isTemperatureConstraintError(error)).toBe(true);
  });

  it('matches OpenAI fixed default temperature rejection', () => {
    const error = Object.assign(
      new Error(
        "400 Unsupported value: 'temperature' does not support 0 with this model. Only the default (1) value is supported.",
      ),
      { status: 400 },
    );
    expect(isTemperatureConstraintError(error)).toBe(true);
  });

  it('ignores non-400 or non-temperature errors', () => {
    expect(
      isTemperatureConstraintError(Object.assign(new Error('invalid temperature'), { status: 401 })),
    ).toBe(false);
    expect(
      isTemperatureConstraintError(Object.assign(new Error('invalid model name'), { status: 400 })),
    ).toBe(false);
    expect(isTemperatureConstraintError(new Error('network timeout'))).toBe(false);
  });
});

describe('createChatCompletionWithTemperatureFallback', () => {
  it('retries without temperature when the model only allows the default', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('400 invalid temperature: only 1 is allowed for this model'), {
          status: 400,
        }),
      )
      .mockResolvedValueOnce({ choices: [{ message: { content: 'ok' } }] });
    const client = { chat: { completions: { create } } };
    const payload = {
      model: 'k3.2-flash',
      temperature: 0,
      messages: [{ role: 'user', content: 'hi' }],
    };
    const controller = new AbortController();
    const options = { signal: controller.signal };

    const result = await createChatCompletionWithTemperatureFallback(client, payload, options);

    expect(result).toEqual({ choices: [{ message: { content: 'ok' } }] });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0]).toEqual([payload, options]);
    expect(create.mock.calls[1]).toEqual([
      { model: 'k3.2-flash', messages: [{ role: 'user', content: 'hi' }] },
      options,
    ]);
    expect(payload.temperature).toBe(0);
  });

  it('does not retry when payload has no temperature or error is unrelated', async () => {
    const createNoTemp = vi.fn().mockRejectedValue(new Error('400 invalid temperature'));
    await expect(
      createChatCompletionWithTemperatureFallback(
        { chat: { completions: { create: createNoTemp } } },
        { model: 'm' },
      ),
    ).rejects.toThrow('invalid temperature');
    expect(createNoTemp).toHaveBeenCalledTimes(1);

    const createOther400 = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('400 invalid model'), { status: 400 }));
    await expect(
      createChatCompletionWithTemperatureFallback(
        { chat: { completions: { create: createOther400 } } },
        { model: 'bad', temperature: 0 },
      ),
    ).rejects.toThrow('invalid model');
    expect(createOther400).toHaveBeenCalledTimes(1);
  });

  it('does not retry after caller aborts the request', async () => {
    const controller = new AbortController();
    const create = vi.fn().mockImplementation(async () => {
      controller.abort();
      throw Object.assign(new Error('400 invalid temperature: only 1 is allowed'), { status: 400 });
    });

    await expect(
      createChatCompletionWithTemperatureFallback(
        { chat: { completions: { create } } },
        { model: 'k3.2-flash', temperature: 0 },
        { signal: controller.signal },
      ),
    ).rejects.toThrow('invalid temperature');
    expect(create).toHaveBeenCalledTimes(1);
  });
});
