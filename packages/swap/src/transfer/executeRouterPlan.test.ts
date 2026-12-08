import type { TPapiApi, TPapiTransaction } from '@paraspell/sdk';
import type { PolkadotApi } from '@paraspell/sdk-core';
import { isChainEvm } from '@paraspell/sdk-core';
import type { TxCreator } from 'polkadot-api';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { TRouterPlan } from '../types';
import { executeRouterPlan } from './executeRouterPlan';

const mockSignAndSubmitFinalized = vi.fn();
const mockDisconnect = vi.fn().mockResolvedValue(undefined);
const mockStepApi = {
  signAndSubmitFinalized: mockSignAndSubmitFinalized,
  disconnect: mockDisconnect,
} as unknown as PolkadotApi<unknown, unknown, unknown>;
const mockCreateApiForChain = vi.fn().mockResolvedValue(mockStepApi);
const mockParentSignAndSubmitFinalized = vi.fn();
const mockApi = {
  createApiForChain: mockCreateApiForChain,
  signAndSubmitFinalized: mockParentSignAndSubmitFinalized,
} as unknown as PolkadotApi<unknown, unknown, unknown>;

vi.mock('@paraspell/sdk-core', { spy: true });

describe('executeRouterPlan', () => {
  const mockSigner = {} as TxCreator;
  const mockEvmSigner = {} as TxCreator;
  const mockSenderAddress = 'sender-address';
  const mockEvmSenderAddress = 'evm-sender-address';
  const mockOnStatusChange = vi.fn();

  const baseOptions = {
    signer: mockSigner,
    sender: mockSenderAddress,
    evmSigner: mockEvmSigner,
    evmSenderAddress: mockEvmSenderAddress,
    onStatusChange: mockOnStatusChange,
    api: mockApi,
  };

  const mockPlan = [
    {
      api: {} as unknown as TPapiApi,
      tx: 'tx1' as unknown as TPapiTransaction,
      type: 'TRANSFER',
      chain: 'Astar',
      destinationChain: 'Darwinia',
    },
    {
      api: {} as unknown as TPapiApi,
      tx: 'tx2' as unknown as TPapiTransaction,
      type: 'SWAP',
      chain: 'Unique',
    },
  ] as TRouterPlan<unknown, unknown>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateApiForChain.mockResolvedValue(mockStepApi);
    mockDisconnect.mockResolvedValue(undefined);
    vi.mocked(isChainEvm).mockImplementation((chain) => chain === 'Unique');
  });

  test('should execute plan with both EVM and non-EVM transactions', async () => {
    await executeRouterPlan(mockPlan, { ...baseOptions, destination: 'Darwinia' });
    expect(mockOnStatusChange).toHaveBeenCalledTimes(3);
    expect(mockOnStatusChange).toHaveBeenNthCalledWith(1, {
      chain: 'Astar',
      destinationChain: 'Darwinia',
      type: 'TRANSFER',
      currentStep: 0,
      routerPlan: mockPlan,
    });
    expect(mockOnStatusChange).toHaveBeenNthCalledWith(2, {
      chain: 'Unique',
      type: 'SWAP',
      currentStep: 1,
      routerPlan: mockPlan,
    });
    expect(mockOnStatusChange).toHaveBeenNthCalledWith(3, {
      type: 'COMPLETED',
      currentStep: 1,
      routerPlan: mockPlan,
    });

    expect(mockSignAndSubmitFinalized).toHaveBeenCalledTimes(2);
    expect(mockSignAndSubmitFinalized).toHaveBeenNthCalledWith(1, 'tx1', mockSigner);
    expect(mockSignAndSubmitFinalized).toHaveBeenNthCalledWith(2, 'tx2', mockEvmSigner);
  });

  test('should handle empty plan gracefully', async () => {
    await executeRouterPlan([], { ...baseOptions, destination: 'Darwinia' });
    expect(mockOnStatusChange).toHaveBeenCalledWith({
      type: 'COMPLETED',
      routerPlan: [],
      currentStep: -1,
    });
    expect(mockSignAndSubmitFinalized).not.toHaveBeenCalled();
  });

  test('should work without onStatusChange callback', async () => {
    await executeRouterPlan(mockPlan, {
      ...baseOptions,
      destination: 'Darwinia',
      onStatusChange: undefined,
    });
    expect(mockSignAndSubmitFinalized).toHaveBeenCalledTimes(2);
  });

  test('should handle mixed chain types correctly', async () => {
    const mixedPlan = [
      { ...mockPlan[0], chain: 'Ethereum' },
      { ...mockPlan[1], chain: 'Polkadot' },
    ] as TRouterPlan<unknown, unknown>;

    vi.mocked(isChainEvm).mockImplementation((chain) => chain === 'Ethereum');

    await executeRouterPlan(mixedPlan, { ...baseOptions, destination: 'Darwinia' });

    expect(mockSignAndSubmitFinalized).toHaveBeenNthCalledWith(1, 'tx1', mockEvmSigner);
    expect(mockSignAndSubmitFinalized).toHaveBeenNthCalledWith(2, 'tx2', mockSigner);
  });

  test('should create and disconnect a chain-initialized api for each step instead of using uninitialized parent api', async () => {
    const astarSign = vi.fn().mockResolvedValue('0xhash1');
    const astarDisconnect = vi.fn().mockResolvedValue(undefined);
    const uniqueSign = vi.fn().mockResolvedValue('0xhash2');
    const uniqueDisconnect = vi.fn().mockResolvedValue(undefined);

    const astarApi = {
      signAndSubmitFinalized: astarSign,
      disconnect: astarDisconnect,
    } as unknown as PolkadotApi<unknown, unknown, unknown>;
    const uniqueApi = {
      signAndSubmitFinalized: uniqueSign,
      disconnect: uniqueDisconnect,
    } as unknown as PolkadotApi<unknown, unknown, unknown>;

    mockCreateApiForChain.mockResolvedValueOnce(astarApi).mockResolvedValueOnce(uniqueApi);

    const hashes = await executeRouterPlan(mockPlan, { ...baseOptions, destination: 'Darwinia' });

    expect(hashes).toEqual(['0xhash1', '0xhash2']);
    expect(mockCreateApiForChain).toHaveBeenNthCalledWith(1, 'Astar');
    expect(mockCreateApiForChain).toHaveBeenNthCalledWith(2, 'Unique');
    expect(astarSign).toHaveBeenCalledWith('tx1', mockSigner);
    expect(uniqueSign).toHaveBeenCalledWith('tx2', mockEvmSigner);
    expect(astarDisconnect).toHaveBeenCalledTimes(1);
    expect(uniqueDisconnect).toHaveBeenCalledTimes(1);
    expect(mockParentSignAndSubmitFinalized).not.toHaveBeenCalled();
  });

  test('should disconnect step api even when signAndSubmitFinalized rejects', async () => {
    const submitError = new Error('Module dispatch error');
    mockSignAndSubmitFinalized.mockRejectedValueOnce(submitError);

    await expect(
      executeRouterPlan(mockPlan, { ...baseOptions, destination: 'Darwinia' }),
    ).rejects.toThrow(submitError);

    expect(mockCreateApiForChain).toHaveBeenCalledTimes(1);
    expect(mockCreateApiForChain).toHaveBeenCalledWith('Astar');
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
  });
});
