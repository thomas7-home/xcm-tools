import type { TApiType, TChain, TTransactionContext } from '@paraspell/sdk';
import { isChainEvm } from '@paraspell/sdk';
import type { ApiPromise } from '@polkadot/api';
import type { Signer } from '@polkadot/api/types';
import type { DedotClient } from 'dedot';
import type { PolkadotClient, TxCreator } from 'polkadot-api';
import { Binary } from 'polkadot-api';

import type { TApiTransaction, TProgressSwapEvent } from '../types';
import type { TApi, TTransaction } from './importSdk';
import { importSdk } from './importSdk';
import { submitTx } from './submitTransaction';

const selectSigner = (
  chain: TChain,
  signer: TxCreator | Signer,
  evmSigner?: TxCreator | Signer,
): TxCreator | Signer => (isChainEvm(chain) ? (evmSigner ?? signer) : signer);

const selectSenderAddress = (
  chain: TChain,
  senderAddress: string,
  evmSenderAddress?: string,
): string =>
  isChainEvm(chain) ? evmSenderAddress || senderAddress : senderAddress;

const txFromHex = async (
  apiType: TApiType,
  api: TApi,
  hex: string,
): Promise<TTransaction> => {
  if (apiType === 'DEDOT') {
    return (api as DedotClient).toTx(hex as `0x${string}`);
  } else if (apiType === 'PJS') {
    return (api as ApiPromise).tx(hex);
  } else {
    const callData = Binary.fromHex(hex);
    return (api as PolkadotClient)
      .getUnsafeApi()
      .txFromCallData(callData) as Promise<TTransaction>;
  }
};

export const submitApiTransactions = async ({
  transactions,
  apiType,
  signer,
  senderAddress,
  evmSigner,
  evmSenderAddress,
  onStatusChange,
}: {
  transactions: TApiTransaction[];
  apiType: TApiType;
  signer: TxCreator | Signer;
  senderAddress: string;
  evmSigner?: TxCreator | Signer;
  evmSenderAddress?: string;
  onStatusChange?: (status: TProgressSwapEvent) => void;
}) => {
  const { createChainClient } = await importSdk(apiType);

  for (const [index, { type, chain, tx: txHex }] of transactions.entries()) {
    onStatusChange?.({
      type,
      currentStep: index,
      routerPlan: transactions,
    });

    const api = await createChainClient(chain);
    const tx = await txFromHex(apiType, api, txHex);

    await submitTx(
      apiType,
      api,
      tx,
      selectSigner(chain, signer, evmSigner),
      selectSenderAddress(chain, senderAddress, evmSenderAddress),
    );
  }

  onStatusChange?.({
    type: 'COMPLETED',
    currentStep: transactions.length - 1,
    routerPlan: transactions,
  });
};

export const submitSdkTransactions = async ({
  txContexts,
  apiType,
  signer,
  senderAddress,
  evmSigner,
  evmSenderAddress,
  onStatusChange,
}: {
  txContexts: TTransactionContext<TApi, TTransaction>[];
  apiType: TApiType;
  signer: TxCreator | Signer;
  senderAddress: string;
  evmSigner?: TxCreator | Signer;
  evmSenderAddress?: string;
  onStatusChange?: (status: TProgressSwapEvent) => void;
}) => {
  for (const [index, txContext] of txContexts.entries()) {
    onStatusChange?.({
      type: txContext.type,
      currentStep: index,
      routerPlan: txContexts,
    });

    await submitTx(
      apiType,
      txContext.api,
      txContext.tx,
      selectSigner(txContext.chain, signer, evmSigner),
      selectSenderAddress(txContext.chain, senderAddress, evmSenderAddress),
    );
  }

  onStatusChange?.({
    type: 'COMPLETED',
    currentStep: txContexts.length - 1,
    routerPlan: txContexts,
  });
};
