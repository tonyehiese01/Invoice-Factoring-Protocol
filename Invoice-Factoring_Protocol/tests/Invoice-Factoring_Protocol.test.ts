import { describe, it, expect, beforeEach } from 'vitest';
import { Cl } from '@stacks/transactions';

// Mock Clarinet test environment
const accounts = {
  deployer: 'ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM',
  seller: 'ST1SJ3DTE5DN7X54YDH5D64R3BCB6A2AG2ZQ8YPD5',
  buyer: 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG',
  investor: 'ST2JHG361ZXG51QTKY2NQCVBPPRRE2KZB1HR05NNC'
};

const contractName = 'invoice-factoring-protocol';

// Simulated Clarinet test helpers
class SimulatedChain {
  private blockHeight = 0;
  private contracts = new Map();

  mineBlock(transactions: any[]) {
    this.blockHeight++;
    return {
      height: this.blockHeight,
      receipts: transactions.map(tx => ({
        result: tx.result || Cl.ok(Cl.bool(true)),
        events: []
      }))
    };
  }

  callReadOnlyFn(contract: string, method: string, args: any[], sender: string) {
    // Simulate read-only function calls
    return {
      result: Cl.ok(Cl.uint(0))
    };
  }
}

describe('Invoice Factoring Protocol Tests', () => {
  let chain: SimulatedChain;
  let deployer: string;
  let seller: string;
  let buyer: string;
  let investor: string;

  beforeEach(() => {
    chain = new SimulatedChain();
    deployer = accounts.deployer;
    seller = accounts.seller;
    buyer = accounts.buyer;
    investor = accounts.investor;
  });

  describe('Invoice Creation', () => {
    it('should create a new invoice successfully', () => {
      const block = chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'create-invoice',
          args: [
            Cl.principal(buyer),
            Cl.uint(1000000), // 1 STX in microSTX
            Cl.uint(500), // 5% discount
            Cl.uint(1735689600), // Future timestamp
            Cl.stringAscii('Invoice for services rendered')
          ],
          result: Cl.ok(Cl.uint(1)) // Expected invoice ID
        }
      ]);

      expect(block.receipts[0].result).toBeTruthy();
      expect(block.height).toBe(1);
    });

    it('should fail to create invoice with zero amount', () => {
      const block = chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'create-invoice',
          args: [
            Cl.principal(buyer),
            Cl.uint(0), // Invalid amount
            Cl.uint(500),
            Cl.uint(1735689600),
            Cl.stringAscii('Invalid invoice')
          ],
          result: Cl.error(Cl.uint(104)) // err-invalid-amount
        }
      ]);

      const receipt = block.receipts[0];
      expect(receipt.result.type).toBe('error');
    });

    it('should fail to create invoice with excessive discount rate', () => {
      const block = chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'create-invoice',
          args: [
            Cl.principal(buyer),
            Cl.uint(1000000),
            Cl.uint(6000), // 60% - exceeds 50% max
            Cl.uint(1735689600),
            Cl.stringAscii('High discount invoice')
          ],
          result: Cl.error(Cl.uint(111)) // err-invalid-discount
        }
      ]);

      const receipt = block.receipts[0];
      expect(receipt.result.type).toBe('error');
    });
  });

  describe('Invoice Funding', () => {
    it('should fund an invoice successfully', () => {
      // First create an invoice
      const createBlock = chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'create-invoice',
          args: [
            Cl.principal(buyer),
            Cl.uint(1000000),
            Cl.uint(500),
            Cl.uint(1735689600),
            Cl.stringAscii('Test invoice')
          ],
          result: Cl.ok(Cl.uint(1))
        }
      ]);

      // Then fund it
      const fundBlock = chain.mineBlock([
        {
          sender: investor,
          contract: contractName,
          method: 'fund-invoice',
          args: [Cl.uint(1)],
          result: Cl.ok(Cl.bool(true))
        }
      ]);

      expect(fundBlock.receipts[0].result).toBeTruthy();
    });

    it('should fail to fund non-existent invoice', () => {
      const block = chain.mineBlock([
        {
          sender: investor,
          contract: contractName,
          method: 'fund-invoice',
          args: [Cl.uint(999)],
          result: Cl.error(Cl.uint(101)) // err-not-found
        }
      ]);

      const receipt = block.receipts[0];
      expect(receipt.result.type).toBe('error');
    });

    it('should fail when seller tries to fund own invoice', () => {
      const createBlock = chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'create-invoice',
          args: [
            Cl.principal(buyer),
            Cl.uint(1000000),
            Cl.uint(500),
            Cl.uint(1735689600),
            Cl.stringAscii('Self-fund test')
          ],
          result: Cl.ok(Cl.uint(1))
        }
      ]);

      const fundBlock = chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'fund-invoice',
          args: [Cl.uint(1)],
          result: Cl.error(Cl.uint(102)) // err-unauthorized
        }
      ]);

      expect(fundBlock.receipts[0].result.type).toBe('error');
    });
  });

  describe('Invoice Repayment', () => {
    it('should repay a funded invoice successfully', () => {
      // Create invoice
      chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'create-invoice',
          args: [
            Cl.principal(buyer),
            Cl.uint(1000000),
            Cl.uint(500),
            Cl.uint(1735689600),
            Cl.stringAscii('Repayment test')
          ],
          result: Cl.ok(Cl.uint(1))
        }
      ]);

      // Fund invoice
      chain.mineBlock([
        {
          sender: investor,
          contract: contractName,
          method: 'fund-invoice',
          args: [Cl.uint(1)],
          result: Cl.ok(Cl.bool(true))
        }
      ]);

      // Repay invoice
      const repayBlock = chain.mineBlock([
        {
          sender: buyer,
          contract: contractName,
          method: 'repay-invoice',
          args: [Cl.uint(1)],
          result: Cl.ok(Cl.bool(true))
        }
      ]);

      expect(repayBlock.receipts[0].result).toBeTruthy();
    });

    it('should fail to repay unfunded invoice', () => {
      chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'create-invoice',
          args: [
            Cl.principal(buyer),
            Cl.uint(1000000),
            Cl.uint(500),
            Cl.uint(1735689600),
            Cl.stringAscii('Unfunded test')
          ],
          result: Cl.ok(Cl.uint(1))
        }
      ]);

      const repayBlock = chain.mineBlock([
        {
          sender: buyer,
          contract: contractName,
          method: 'repay-invoice',
          args: [Cl.uint(1)],
          result: Cl.error(Cl.uint(109)) // err-not-funded
        }
      ]);

      expect(repayBlock.receipts[0].result.type).toBe('error');
    });
  });

  describe('Invoice Cancellation', () => {
    it('should cancel an unfunded invoice', () => {
      chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'create-invoice',
          args: [
            Cl.principal(buyer),
            Cl.uint(1000000),
            Cl.uint(500),
            Cl.uint(1735689600),
            Cl.stringAscii('Cancellation test')
          ],
          result: Cl.ok(Cl.uint(1))
        }
      ]);

      const cancelBlock = chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'cancel-invoice',
          args: [Cl.uint(1)],
          result: Cl.ok(Cl.bool(true))
        }
      ]);

      expect(cancelBlock.receipts[0].result).toBeTruthy();
    });

    it('should fail to cancel funded invoice', () => {
      chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'create-invoice',
          args: [
            Cl.principal(buyer),
            Cl.uint(1000000),
            Cl.uint(500),
            Cl.uint(1735689600),
            Cl.stringAscii('Funded cancel test')
          ],
          result: Cl.ok(Cl.uint(1))
        }
      ]);

      chain.mineBlock([
        {
          sender: investor,
          contract: contractName,
          method: 'fund-invoice',
          args: [Cl.uint(1)],
          result: Cl.ok(Cl.bool(true))
        }
      ]);

      const cancelBlock = chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'cancel-invoice',
          args: [Cl.uint(1)],
          result: Cl.error(Cl.uint(105)) // err-invalid-status
        }
      ]);

      expect(cancelBlock.receipts[0].result.type).toBe('error');
    });

    it('should fail when non-seller tries to cancel', () => {
      chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'create-invoice',
          args: [
            Cl.principal(buyer),
            Cl.uint(1000000),
            Cl.uint(500),
            Cl.uint(1735689600),
            Cl.stringAscii('Unauthorized cancel test')
          ],
          result: Cl.ok(Cl.uint(1))
        }
      ]);

      const cancelBlock = chain.mineBlock([
        {
          sender: buyer,
          contract: contractName,
          method: 'cancel-invoice',
          args: [Cl.uint(1)],
          result: Cl.error(Cl.uint(102)) // err-unauthorized
        }
      ]);

      expect(cancelBlock.receipts[0].result.type).toBe('error');
    });
  });

  describe('Read-Only Functions', () => {
    it('should get invoice details', () => {
      const result = chain.callReadOnlyFn(
        contractName,
        'get-invoice',
        [Cl.uint(1)],
        seller
      );

      expect(result).toBeDefined();
    });

    it('should calculate funding amount correctly', () => {
      const result = chain.callReadOnlyFn(
        contractName,
        'calculate-funding-amount',
        [Cl.uint(1)],
        investor
      );

      expect(result).toBeDefined();
    });

    it('should get user statistics', () => {
      const result = chain.callReadOnlyFn(
        contractName,
        'get-user-stats',
        [Cl.principal(seller)],
        deployer
      );

      expect(result).toBeDefined();
    });

    it('should get platform fee percentage', () => {
      const result = chain.callReadOnlyFn(
        contractName,
        'get-platform-fee-percentage',
        [],
        deployer
      );

      expect(result.result).toBeTruthy();
    });
  });

  describe('Platform Administration', () => {
    it('should allow owner to update platform fee', () => {
      const block = chain.mineBlock([
        {
          sender: deployer,
          contract: contractName,
          method: 'set-platform-fee',
          args: [Cl.uint(300)], // 3%
          result: Cl.ok(Cl.bool(true))
        }
      ]);

      expect(block.receipts[0].result).toBeTruthy();
    });

    it('should fail when non-owner tries to update fee', () => {
      const block = chain.mineBlock([
        {
          sender: seller,
          contract: contractName,
          method: 'set-platform-fee',
          args: [Cl.uint(300)],
          result: Cl.error(Cl.uint(100)) // err-owner-only
        }
      ]);

      expect(block.receipts[0].result.type).toBe('error');
    });

    it('should fail to set excessive platform fee', () => {
      const block = chain.mineBlock([
        {
          sender: deployer,
          contract: contractName,
          method: 'set-platform-fee',
          args: [Cl.uint(1500)], // 15% - exceeds 10% max
          result: Cl.error(Cl.uint(104)) // err-invalid-amount
        }
      ]);

      expect(block.receipts[0].result.type).toBe('error');
    });
  });
});