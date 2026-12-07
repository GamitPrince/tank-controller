import { renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useSensorData } from './useSensorData';

vi.mock('@/api/mock', () => ({
  mockClient: {
    getLatestData: vi.fn(),
  },
}));

describe('useSensorData hook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns error when no device ID provided', () => {
    const { result } = renderHook(() => useSensorData(''));
    expect(result.current.error).toBe('No device ID');
  });

  it('renders with mock data when device ID is provided', async () => {
    const { result } = renderHook(() => useSensorData('device-1'));
    // The hook will attempt to fetch, but since we're using default mock
    // it should work without specific setup
    expect(result.current).toHaveProperty('loading');
    expect(result.current).toHaveProperty('error');
    expect(result.current).toHaveProperty('data');
  });
});
