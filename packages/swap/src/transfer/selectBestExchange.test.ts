import type { PolkadotApi, TAssetInfo } from '@paraspell/sdk-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type ExchangeChain from '../exchanges/ExchangeChain';
import type { TBuildTransactionsOptions } from '../types';

const createApiForChainSpy = vi.fn().mockResolvedValue({ getApi: vi.fn().mockReturnValue({}) });
const mockApi = {
  createApiForChain: createApiForChainSpy,
} as unknown as PolkadotApi<unknown, unknown, unknown>;
import { MOCK_TRANSFER_OPTIONS } from '../utils/testUtils';
import { calculateFromExchangeFee } from './createSwapTx';
import { selectBestExchange } from './selectBestExchange';
import { selectBestExchangeCommon } from './selectBestExchangeCommon';

vi.mock('./createSwapTx');
vi.mock('./selectBestExchangeCommon');

const dummyDex = (): ExchangeChain =>
  ({
    chain: 'Acala',
    exchangeChain: 'Acala',
    createApiInstance: vi.fn().mockResolvedValue({}),
    createApiInstancePapi: vi.fn().mockResolvedValue({}),
    swapCurrency: vi.fn().mockResolvedValue({ amountOut: '123' }),
  }) as unknown as ExchangeChain;

const fee = 10n;

describe('selectBestExchange', () => {
  let baseOptions: TBuildTransactionsOptions<unknown, unknown, unknown>;

  beforeEach(() => {
    vi.resetAllMocks();

    createApiForChainSpy.mockResolvedValue({
      getApi: vi.fn().mockReturnValue({}),
    });

    baseOptions = {
      ...MOCK_TRANSFER_OPTIONS,
      currencyFrom: { id: '18446744073709551619' },
      currencyTo: { symbol: 'HDX' },
      exchange: 'Acala',
      api: mockApi,
    };

    // fee helper always returns the same deterministic value
    vi.mocked(calculateFromExchangeFee).mockResolvedValue(fee);
  });

  it('resolves with the “best” exchange and forwards the fee to swapCurrency', async () => {
    const dex = dummyDex();

    vi.mocked(selectBestExchangeCommon).mockImplementation(
      async (_options, _originApi, candidateFn) => {
        await candidateFn(
          dex,
          baseOptions.currencyFrom as TAssetInfo,
          baseOptions.currencyTo as TAssetInfo,
          _options,
          '0',
        );

        return dex;
      },
    );

    const spy = vi.spyOn(dex, 'swapCurrency');

    const originApi = undefined;

    const result = await selectBestExchange(baseOptions, originApi);

    expect(selectBestExchangeCommon).toHaveBeenCalledWith(
      baseOptions,
      originApi,
      expect.any(Function),
    );

    expect(result).toBe(dex);

    expect(calculateFromExchangeFee).toHaveBeenCalledTimes(1);
    expect(vi.mocked(calculateFromExchangeFee).mock.calls[0][0].destination).toEqual({
      chain: baseOptions.to,
      address: baseOptions.recipient,
    });

    expect(vi.mocked(spy).mock.calls[0][1]).toBe(fee);
  });

  it('populates origin and destination on modifiedOptions when they differ from the exchange', async () => {
    const dex = dummyDex(); // chain: 'Acala'
    const originApi = { mockOrigin: true };
    const crossChainOptions: TBuildTransactionsOptions<unknown, unknown, unknown> = {
      ...MOCK_TRANSFER_OPTIONS,
      from: 'Polkadot',
      to: 'Hydration',
      currencyFrom: { symbol: 'DOT' },
      currencyTo: { symbol: 'HDX' },
      exchange: 'Acala',
      api: mockApi,
    };

    vi.mocked(selectBestExchangeCommon).mockImplementation(
      async (_options, _originApi, candidateFn) => {
        await candidateFn(
          dex,
          crossChainOptions.currencyFrom as TAssetInfo,
          crossChainOptions.currencyTo as TAssetInfo,
          _options,
          '10000000000',
        );
        return dex;
      },
    );

    const swapSpy = vi.spyOn(dex, 'swapCurrency');

    await selectBestExchange(crossChainOptions, originApi);

    const feeCallArg = vi.mocked(calculateFromExchangeFee).mock.calls[0][0];
    expect(feeCallArg.origin).toMatchObject({
      api: originApi,
      chain: 'Polkadot',
      assetFrom: { symbol: 'DOT' },
    });
    expect(feeCallArg.destination).toEqual({
      chain: 'Hydration',
      address: crossChainOptions.recipient,
    });
    expect(vi.mocked(swapSpy).mock.calls[0][0].origin).toEqual(feeCallArg.origin);
    expect(vi.mocked(swapSpy).mock.calls[0][0].destination).toEqual(feeCallArg.destination);
  });

  it('leaves origin and destination undefined when from and to equal the candidate exchange', async () => {
    const dex = dummyDex(); // chain: 'Acala'
    const originApi = { mockOrigin: true };
    const sameChainOptions: TBuildTransactionsOptions<unknown, unknown, unknown> = {
      ...MOCK_TRANSFER_OPTIONS,
      from: 'Acala',
      to: 'Acala',
      currencyFrom: { symbol: 'ACA' },
      currencyTo: { symbol: 'DOT' },
      exchange: 'Acala',
      api: mockApi,
    };

    vi.mocked(selectBestExchangeCommon).mockImplementation(
      async (_options, _originApi, candidateFn) => {
        await candidateFn(
          dex,
          sameChainOptions.currencyFrom as TAssetInfo,
          sameChainOptions.currencyTo as TAssetInfo,
          _options,
          '10000000000',
        );
        return dex;
      },
    );

    await selectBestExchange(sameChainOptions, originApi);

    const feeCallArg = vi.mocked(calculateFromExchangeFee).mock.calls[0][0];
    expect(feeCallArg.origin).toBeUndefined();
    expect(feeCallArg.destination).toBeUndefined();
  });

  it('propagates errors from selectBestExchangeCommon (e.g. unsupported asset)', async () => {
    const failingOptions: TBuildTransactionsOptions<unknown, unknown, unknown> & {
      api: PolkadotApi<unknown, unknown, unknown>;
    } = {
      ...MOCK_TRANSFER_OPTIONS,
      currencyFrom: { id: 'xyz' },
      currencyTo: { id: '1000099' },
      exchange: 'Acala',
      api: mockApi,
    };

    const err = new Error(
      `Currency ${JSON.stringify(failingOptions.currencyFrom)} is not supported`,
    );

    vi.mocked(selectBestExchangeCommon).mockRejectedValue(err);

    const originApi = undefined;

    await expect(selectBestExchange(failingOptions, originApi)).rejects.toThrow(err);
  });
});
