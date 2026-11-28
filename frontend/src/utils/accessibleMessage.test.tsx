import React from 'react';
import {
  extractAccessibleMessageText,
  installAccessibleMessageAnnouncer,
  runWithoutAccessibleMessageAnnouncement,
  subscribeAccessibleMessages,
  type AccessibleMessageAnnouncement,
} from './accessibleMessage';

type MockAntdMessage = {
  open: jest.Mock;
  success: jest.Mock;
  error: jest.Mock;
  warning: jest.Mock;
  info: jest.Mock;
};

jest.mock('antd/es/message', () => {
  const mockMessage: Partial<MockAntdMessage> & { open: jest.Mock } = {
    open: jest.fn(),
  };
  mockMessage.success = jest.fn((content: unknown) => mockMessage.open({ type: 'success', content }));
  mockMessage.error = jest.fn((content: unknown) => mockMessage.open({ type: 'error', content }));
  mockMessage.warning = jest.fn((content: unknown) => mockMessage.open({ type: 'warning', content }));
  mockMessage.info = jest.fn((content: unknown) => mockMessage.open({ type: 'info', content }));
  return { __esModule: true, default: mockMessage };
});

const getMockMessage = async (): Promise<MockAntdMessage> => {
  const mod = await import('antd/es/message');
  return mod.default as unknown as MockAntdMessage;
};

describe('accessible AntD message announcer', () => {
  it('extracts readable text from supported AntD message content shapes', () => {
    expect(extractAccessibleMessageText(' Saved   changes ')).toBe('Saved changes');
    expect(extractAccessibleMessageText({ content: ['Login', <strong key="required">required</strong>] })).toBe('Login required');
    expect(extractAccessibleMessageText(<span>Retry <em>payment</em></span>)).toBe('Retry payment');
  });

  it('announces static message helpers once even when they delegate through message.open', async () => {
    const message = await getMockMessage();
    const announcements: AccessibleMessageAnnouncement[] = [];
    const unsubscribe = subscribeAccessibleMessages((announcement) => announcements.push(announcement));
    await installAccessibleMessageAnnouncer();

    message.success('Saved changes');

    expect(announcements).toEqual([
      expect.objectContaining({ text: 'Saved changes', type: 'success' }),
    ]);
    unsubscribe();
  });

  it('announces message.open config content', async () => {
    const message = await getMockMessage();
    const announcements: AccessibleMessageAnnouncement[] = [];
    const unsubscribe = subscribeAccessibleMessages((announcement) => announcements.push(announcement));
    await installAccessibleMessageAnnouncer();

    message.open({ type: 'error', content: <span>Login required</span> });

    expect(announcements).toEqual([
      expect.objectContaining({ text: 'Login required', type: 'error' }),
    ]);
    unsubscribe();
  });

  it('allows local live regions to suppress the global announcement', async () => {
    const message = await getMockMessage();
    const announcements: AccessibleMessageAnnouncement[] = [];
    const unsubscribe = subscribeAccessibleMessages((announcement) => announcements.push(announcement));
    await installAccessibleMessageAnnouncer();

    runWithoutAccessibleMessageAnnouncement(() => message.warning('Checkout already announced this'));

    expect(announcements).toEqual([]);
    unsubscribe();
  });
});
