;; Invoice Factoring Protocol
;; A decentralized platform for invoice financing

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-unauthorized (err u102))
(define-constant err-already-exists (err u103))
(define-constant err-invalid-amount (err u104))
(define-constant err-invalid-status (err u105))
(define-constant err-insufficient-funds (err u106))
(define-constant err-invoice-expired (err u107))
(define-constant err-already-funded (err u108))
(define-constant err-not-funded (err u109))
(define-constant err-payment-failed (err u110))
(define-constant err-invalid-discount (err u111))

;; Data Variables
(define-data-var invoice-nonce uint u0)
(define-data-var platform-fee-percentage uint u250) ;; 2.5% (basis points)
(define-data-var total-invoices-created uint u0)
(define-data-var total-volume-factored uint u0)

;; Invoice Status
;; 0 = Created, 1 = Funded, 2 = Repaid, 3 = Defaulted, 4 = Cancelled

;; Data Maps
(define-map invoices
  { invoice-id: uint }
  {
    seller: principal,
    buyer: principal,
    amount: uint,
    discount-rate: uint, ;; basis points (e.g., 500 = 5%)
    due-timestamp: uint,
    created-timestamp: uint,
    status: uint,
    funder: (optional principal),
    funded-amount: uint,
    description: (string-ascii 256)
  }
)

(define-map invoice-payments
  { invoice-id: uint }
  {
    amount-paid: uint,
    payment-timestamp: uint,
    paid-by: principal
  }
)

(define-map user-stats
  { user: principal }
  {
    invoices-created: uint,
    invoices-funded: uint,
    total-funded-amount: uint,
    total-repaid-amount: uint
  }
)

(define-map platform-balances
  { user: principal }
  { balance: uint }
)

;; Private Functions
(define-private (calculate-discounted-amount (amount uint) (discount-rate uint))
  (let
    (
      (discount (/ (* amount discount-rate) u10000))
    )
    (- amount discount)
  )
)

(define-private (calculate-platform-fee (amount uint))
  (/ (* amount (var-get platform-fee-percentage)) u10000)
)

;; Read-only Functions
(define-read-only (get-invoice (invoice-id uint))
  (map-get? invoices { invoice-id: invoice-id })
)

(define-read-only (get-invoice-payment (invoice-id uint))
  (map-get? invoice-payments { invoice-id: invoice-id })
)

(define-read-only (get-user-stats (user principal))
  (default-to
    { invoices-created: u0, invoices-funded: u0, total-funded-amount: u0, total-repaid-amount: u0 }
    (map-get? user-stats { user: user })
  )
)

(define-read-only (get-platform-balance (user principal))
  (default-to u0
    (get balance (map-get? platform-balances { user: user }))
  )
)

(define-read-only (get-platform-fee-percentage)
  (ok (var-get platform-fee-percentage))
)

(define-read-only (get-total-invoices-created)
  (ok (var-get total-invoices-created))
)

(define-read-only (get-total-volume-factored)
  (ok (var-get total-volume-factored))
)

(define-read-only (calculate-funding-amount (invoice-id uint))
  (match (get-invoice invoice-id)
    invoice (ok (calculate-discounted-amount (get amount invoice) (get discount-rate invoice)))
    (err err-not-found)
  )
)

;; Public Functions

;; Create a new invoice
(define-public (create-invoice 
    (buyer principal)
    (amount uint)
    (discount-rate uint)
    (due-timestamp uint)
    (description (string-ascii 256)))
  (let
    (
      (invoice-id (+ (var-get invoice-nonce) u1))
      (current-time u1730880000) ;; Simulated timestamp - in production, use stacks-block-time
    )
    (asserts! (> amount u0) (err err-invalid-amount))
    (asserts! (<= discount-rate u5000) (err err-invalid-discount)) ;; Max 50% discount
    (asserts! (> due-timestamp current-time) (err err-invoice-expired))
    
    ;; Create invoice
    (map-set invoices
      { invoice-id: invoice-id }
      {
        seller: tx-sender,
        buyer: buyer,
        amount: amount,
        discount-rate: discount-rate,
        due-timestamp: due-timestamp,
        created-timestamp: current-time,
        status: u0,
        funder: none,
        funded-amount: u0,
        description: description
      }
    )
    
    ;; Update counters
    (var-set invoice-nonce invoice-id)
    (var-set total-invoices-created (+ (var-get total-invoices-created) u1))
    
    ;; Update user stats
    (let
      (
        (stats (get-user-stats tx-sender))
      )
      (map-set user-stats
        { user: tx-sender }
        {
          invoices-created: (+ (get invoices-created stats) u1),
          invoices-funded: (get invoices-funded stats),
          total-funded-amount: (get total-funded-amount stats),
          total-repaid-amount: (get total-repaid-amount stats)
        }
      )
    )
    
    (ok invoice-id)
  )
)

;; Fund an invoice (investor provides liquidity)
(define-public (fund-invoice (invoice-id uint))
  (let
    (
      (invoice (unwrap! (get-invoice invoice-id) (err err-not-found)))
      (current-time u1730880000)
      (funding-amount (calculate-discounted-amount (get amount invoice) (get discount-rate invoice)))
      (platform-fee (calculate-platform-fee funding-amount))
      (seller-receives (- funding-amount platform-fee))
    )
    ;; Validations
    (asserts! (is-eq (get status invoice) u0) (err err-invalid-status))
    (asserts! (> (get due-timestamp invoice) current-time) (err err-invoice-expired))
    (asserts! (not (is-eq tx-sender (get seller invoice))) (err err-unauthorized))
    
    ;; Transfer funds from funder to seller
    (unwrap! (stx-transfer? seller-receives tx-sender (get seller invoice)) (err err-payment-failed))
    
    ;; Transfer platform fee to contract
    (unwrap! (stx-transfer? platform-fee tx-sender contract-owner) (err err-payment-failed))
    
    ;; Update invoice status
    (map-set invoices
      { invoice-id: invoice-id }
      (merge invoice {
        status: u1,
        funder: (some tx-sender),
        funded-amount: funding-amount
      })
    )
    
    ;; Update platform stats
    (var-set total-volume-factored (+ (var-get total-volume-factored) funding-amount))
    
    ;; Update funder stats
    (let
      (
        (stats (get-user-stats tx-sender))
      )
      (map-set user-stats
        { user: tx-sender }
        {
          invoices-created: (get invoices-created stats),
          invoices-funded: (+ (get invoices-funded stats) u1),
          total-funded-amount: (+ (get total-funded-amount stats) funding-amount),
          total-repaid-amount: (get total-repaid-amount stats)
        }
      )
    )
    
    (ok true)
  )
)

;; Repay invoice (buyer pays back)
(define-public (repay-invoice (invoice-id uint))
  (let
    (
      (invoice (unwrap! (get-invoice invoice-id) (err err-not-found)))
      (current-time u1730880000)
      (funder (unwrap! (get funder invoice) (err err-not-funded)))
      (repayment-amount (get amount invoice))
    )
    ;; Validations
    (asserts! (is-eq (get status invoice) u1) (err err-invalid-status))
    (asserts! (or (is-eq tx-sender (get buyer invoice)) 
                  (is-eq tx-sender (get seller invoice))) 
              (err err-unauthorized))
    
    ;; Transfer repayment from buyer to funder
    (unwrap! (stx-transfer? repayment-amount tx-sender funder) (err err-payment-failed))
    
    ;; Update invoice status
    (map-set invoices
      { invoice-id: invoice-id }
      (merge invoice { status: u2 })
    )
    
    ;; Record payment
    (map-set invoice-payments
      { invoice-id: invoice-id }
      {
        amount-paid: repayment-amount,
        payment-timestamp: current-time,
        paid-by: tx-sender
      }
    )
    
    ;; Update funder stats
    (let
      (
        (stats (get-user-stats funder))
      )
      (map-set user-stats
        { user: funder }
        {
          invoices-created: (get invoices-created stats),
          invoices-funded: (get invoices-funded stats),
          total-funded-amount: (get total-funded-amount stats),
          total-repaid-amount: (+ (get total-repaid-amount stats) repayment-amount)
        }
      )
    )
    
    (ok true)
  )
)

;; Cancel invoice (only seller, only if not funded)
(define-public (cancel-invoice (invoice-id uint))
  (let
    (
      (invoice (unwrap! (get-invoice invoice-id) (err err-not-found)))
    )
    (asserts! (is-eq tx-sender (get seller invoice)) (err err-unauthorized))
    (asserts! (is-eq (get status invoice) u0) (err err-invalid-status))
    
    (map-set invoices
      { invoice-id: invoice-id }
      (merge invoice { status: u4 })
    )
    
    (ok true)
  )
)

;; Mark invoice as defaulted (can be called by funder after due date)
(define-public (mark-defaulted (invoice-id uint))
  (let
    (
      (invoice (unwrap! (get-invoice invoice-id) (err err-not-found)))
      (current-time u1730880000)
      (funder (unwrap! (get funder invoice) (err err-not-funded)))
    )
    (asserts! (is-eq tx-sender funder) (err err-unauthorized))
    (asserts! (is-eq (get status invoice) u1) (err err-invalid-status))
    (asserts! (> current-time (get due-timestamp invoice)) (err err-invoice-expired))
    
    (map-set invoices
      { invoice-id: invoice-id }
      (merge invoice { status: u3 })
    )
    
    (ok true)
  )
)

;; Admin function to update platform fee
(define-public (set-platform-fee (new-fee uint))
  (begin
    (asserts! (is-eq tx-sender contract-owner) (err err-owner-only))
    (asserts! (<= new-fee u1000) (err err-invalid-amount)) ;; Max 10%
    (var-set platform-fee-percentage new-fee)
    (ok true)
  )
)