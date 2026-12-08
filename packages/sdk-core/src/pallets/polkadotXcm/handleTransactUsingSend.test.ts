import { Parents, Version } from '@paraspell/sdk-common'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { PolkadotApi } from '../../api'
import { UnsupportedOperationError } from '../../errors'
import type { TPolkadotXCMTransferOptions } from '../../types'
import {
  addXcmVersionHeader,
  createAsset,
  createBeneficiaryLocation,
  createDestination
} from '../../utils'
import { createBuyExecution } from './createBuyExecution'
import { createTransactInstructions } from './createTransact'
import { handleTransactUsingSend } from './handleTransactUsingSend'

vi.mock('../../utils')

vi.mock('./createBuyExecution', () => ({
  createBuyExecution: vi.fn().mockReturnValue([{ BuyExecution: 'feeInstruction' }])
}))

vi.mock('./createTransact', () => ({
  createTransactInstructions: vi.fn().mockResolvedValue([{ Transact: 'transactInstruction' }])
}))

describe('handleTransactUsingSend', () => {
  let api: PolkadotApi<unknown, unknown, unknown>

  const localizedDestLocation = { parents: Parents.ONE, interior: { Here: null } }
  const destAsset = {
    id: localizedDestLocation,
    fun: { Fungible: 1000n }
  }

  beforeEach(() => {
    api = {
      getXcmPallet: vi.fn().mockReturnValue('PolkadotXcm'),
      localizeLocation: vi.fn().mockReturnValue(localizedDestLocation)
    } as unknown as PolkadotApi<unknown, unknown, unknown>
    vi.mocked(addXcmVersionHeader).mockImplementation(obj => obj)
    vi.mocked(createAsset).mockReturnValue(destAsset)
    vi.mocked(createBeneficiaryLocation).mockReturnValue({
      parents: 0,
      interior: 'Here'
    })
  })

  const createMockOptions = (
    overrides: Partial<TPolkadotXCMTransferOptions<unknown, unknown, unknown>> = {}
  ) =>
    ({
      api,
      chain: 'Acala',
      destination: 'Astar',
      destChain: 'Astar',
      address: '5FMockAddress',
      paraIdTo: 2000,
      version: Version.V4,
      asset: {
        id: { parents: Parents.ZERO, interior: { Here: null } },
        fun: { Fungible: 1000n }
      },
      assetInfo: {
        symbol: 'DOT',
        decimals: 10,
        existentialDeposit: '1000',
        amount: 1000n,
        location: { parents: Parents.ONE, interior: { Here: null } }
      },
      transactOptions: {
        call: '0x1234'
      },
      ...overrides
    }) as TPolkadotXCMTransferOptions<unknown, unknown, unknown>

  describe('Error handling', () => {
    it('should throw UnsupportedOperationError when transactOptions.call is not defined', async () => {
      const options = createMockOptions({
        transactOptions: undefined
      })

      await expect(handleTransactUsingSend(options)).rejects.toThrow(UnsupportedOperationError)
      await expect(handleTransactUsingSend(options)).rejects.toThrow(
        'Cannot use handleTransactUsingSend without transactOptions.call defined'
      )
    })

    it('should throw UnsupportedOperationError when destChain is not provided', async () => {
      const options = createMockOptions({
        destChain: undefined
      })

      await expect(handleTransactUsingSend(options)).rejects.toThrow(UnsupportedOperationError)
      await expect(handleTransactUsingSend(options)).rejects.toThrow(
        'destChain must be provided when using handleTransactUsingSend'
      )
    })
  })

  describe('Message construction', () => {
    it('should construct message with destination-localized asset and correct XCM instructions in order', async () => {
      const options = createMockOptions()
      const localizeLocationSpy = vi.spyOn(api, 'localizeLocation')

      const result = await handleTransactUsingSend(options)

      expect(localizeLocationSpy).toHaveBeenCalledWith(
        options.destChain,
        options.assetInfo.location,
        options.chain
      )
      expect(createAsset).toHaveBeenCalledWith(
        options.version,
        options.assetInfo.amount,
        localizedDestLocation
      )
      expect(createBuyExecution).toHaveBeenCalledWith(destAsset)
      expect(createTransactInstructions).toHaveBeenCalledWith(
        api,
        options.transactOptions,
        options.version,
        options.destChain,
        options.recipient
      )
      expect(createBeneficiaryLocation).toHaveBeenCalledWith({
        api,
        address: options.recipient,
        version: options.version
      })

      const expectedMessage = [
        {
          WithdrawAsset: [destAsset]
        },
        { BuyExecution: 'feeInstruction' },
        { Transact: 'transactInstruction' },
        {
          RefundSurplus: undefined
        },
        {
          DepositAsset: {
            assets: { Wild: { AllCounted: 1 } },
            beneficiary: {
              parents: 0,
              interior: 'Here'
            }
          }
        }
      ]

      expect(result.params.message).toEqual(expectedMessage)
    })
  })

  describe('Return value structure', () => {
    it('should return correct extrinsic structure', async () => {
      const options = createMockOptions()
      const getXcmPalletSpy = vi.spyOn(api, 'getXcmPallet')

      const result = await handleTransactUsingSend(options)

      expect(getXcmPalletSpy).toHaveBeenCalledWith(options.chain)
      expect(result).toHaveProperty('module')
      expect(result).toHaveProperty('method')
      expect(result).toHaveProperty('params')
      expect(result.module).toBe('PolkadotXcm')
      expect(result.method).toBe('send')
      expect(result.params).toHaveProperty('dest')
      expect(result.params).toHaveProperty('message')
    })

    it('should call createDestination with correct parameters', async () => {
      const options = createMockOptions()

      await handleTransactUsingSend(options)

      expect(createDestination).toHaveBeenCalledWith(
        options.api,
        options.version,
        options.chain,
        options.destination,
        options.paraIdTo
      )
    })
  })
})
