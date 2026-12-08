import { isChainEvm } from '@paraspell/sdk-core';

import type { TExecuteRouterPlanOptions } from '../types';
import { type TRouterPlan } from '../types';

export const executeRouterPlan = async <TApi, TRes, TSigner, TCustomChain extends string = never>(
  plan: TRouterPlan<TApi, TRes>,
  {
    signer,
    evmSigner,
    onStatusChange,
    api,
  }: TExecuteRouterPlanOptions<TApi, TRes, TSigner, TCustomChain>,
): Promise<string[]> => {
  const txHashes: string[] = [];

  for (const [currentStep, { tx, type, chain, destinationChain }] of plan.entries()) {
    onStatusChange?.({
      chain,
      destinationChain,
      type,
      currentStep: currentStep,
      routerPlan: plan,
    });

    const stepApi = await api.createApiForChain(chain);
    try {
      if (isChainEvm(chain)) {
        // Evm signer is guaranteed to be defined here
        // because of prior validation
        txHashes.push(await stepApi.signAndSubmitFinalized(tx, evmSigner as TSigner));
      } else {
        txHashes.push(await stepApi.signAndSubmitFinalized(tx, signer));
      }
    } finally {
      await stepApi.disconnect();
    }
  }

  onStatusChange?.({
    type: 'COMPLETED',
    currentStep: plan.length - 1,
    routerPlan: plan,
  });

  return txHashes;
};
