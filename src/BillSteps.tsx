import { useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowLeft, ArrowRight, Check, ChevronDown, CircleAlert, Image as ImageIcon, Minus,
  Plus, QrCode, ReceiptText, Save, Share2, Trash2, UserRoundPlus, UsersRound, Wallet,
} from 'lucide-react'
import {
  calculateShares, formatMoney, itemPeople, makeId, newItem, readMoney, validUpi, billAmounts,
} from './bill'
import type { Bill, Friend, Item } from './bill'

export type UpdateBill = (update: (current: Bill) => Bill) => void
export type Share = ReturnType<typeof calculateShares>[number]
export type PaymentMode = 'qr' | 'share'

export function SectionHeading({ icon, title, description }: {
  icon: ReactNode
  title: string
  description: string
}) {
  return (
    <div className="section-heading">
      <span className="icon-tile">{icon}</span>
      <div><h2 tabIndex={-1}>{title}</h2><p>{description}</p></div>
    </div>
  )
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  return children ? <p className="error-message" role="alert"><CircleAlert size={17} />{children}</p> : null
}

function StepActions({ onBack, label, onNext }: { onBack: () => void; label: string; onNext: () => void }) {
  return (
    <div className="step-actions">
      <button type="button" className="button secondary" onClick={onBack}><ArrowLeft size={17} /> Back</button>
      <button type="button" className="button primary" onClick={onNext}>{label} <ArrowRight size={17} /></button>
    </div>
  )
}

export function ReviewStep({ bill, update, error, photo, scanNote, onBack, onNext, onPhoto }: {
  bill: Bill
  update: UpdateBill
  error: string
  photo: string
  scanNote: string
  onBack: () => void
  onNext: () => void
  onPhoto: () => void
}) {
  const total = billAmounts(bill).total

  function editItem(id: string, field: keyof Omit<Item, 'id'>, value: string) {
    update(current => ({
      ...current,
      items: current.items.map(item => item.id === id ? { ...item, [field]: value } : item),
      paid: field === 'amount' ? [] : current.paid,
    }))
  }

  function removeItem(id: string) {
    update(current => {
      const portions = { ...current.portions }
      delete portions[id]
      return { ...current, items: current.items.filter(item => item.id !== id), portions, paid: [] }
    })
  }

  return (
    <section className="panel work-panel">
      <SectionHeading icon={<ReceiptText size={22} />} title="Review bill items" description="Check each dish, quantity, and line amount." />
      {scanNote && <div className="notice"><CircleAlert size={17} />{scanNote}</div>}
      {photo && <button className="text-button receipt-photo-link" onClick={onPhoto}><ImageIcon size={17} /> View original receipt</button>}
      <label className="field bill-title">
        <span>Bill name <small>Optional</small></span>
        <input value={bill.title} maxLength={70} placeholder="e.g. Friday dinner" onChange={event => update(current => ({ ...current, title: event.target.value }))} />
      </label>
      <div className="item-table">
        <div className="item-columns item-head" aria-hidden="true"><span>Item</span><span>Qty</span><span>Line amount</span><span /></div>
        {bill.items.map((item, index) => (
          <div className="item-columns" key={item.id}>
            <input aria-label={`Item ${index + 1} name`} maxLength={100} placeholder="Dish name" value={item.name} onChange={event => editItem(item.id, 'name', event.target.value)} />
            <input aria-label={`Item ${index + 1} quantity`} inputMode="numeric" maxLength={4} value={item.quantity} onChange={event => editItem(item.id, 'quantity', event.target.value)} />
            <div className="money-field">
              <span aria-hidden="true">₹</span>
              <input aria-label={`Item ${index + 1} line amount`} inputMode="decimal" maxLength={15} placeholder="0.00" value={item.amount} onChange={event => editItem(item.id, 'amount', event.target.value)} />
            </div>
            <button type="button" className="icon-button remove" aria-label={`Remove ${item.name || 'item ' + (index + 1)}`} onClick={() => removeItem(item.id)}><Trash2 size={17} /></button>
          </div>
        ))}
      </div>
      <button className="button secondary small add-item" onClick={() => update(current => ({ ...current, items: [...current.items, newItem()] }))}><Plus size={17} /> Add item</button>
      <div className="adjustment-fields">
        <label className="field">
          <span>Taxes &amp; fees</span>
          <div className="money-field"><span aria-hidden="true">₹</span><input placeholder="0.00" inputMode="decimal" maxLength={15} value={bill.fees} onChange={event => update(current => ({ ...current, fees: event.target.value, paid: [] }))} /></div>
        </label>
        <label className="field">
          <span>Discount</span>
          <div className="money-field"><span aria-hidden="true">₹</span><input placeholder="0.00" inputMode="decimal" maxLength={15} value={bill.discount} onChange={event => update(current => ({ ...current, discount: event.target.value, paid: [] }))} /></div>
        </label>
      </div>
      {bill.receiptTotal !== null && total !== bill.receiptTotal && (
        <div className="notice"><CircleAlert size={17} /><span>The scanned total is {formatMoney(bill.receiptTotal)}. Check the line amounts, taxes, and discounts before continuing.</span></div>
      )}
      <ErrorMessage>{error}</ErrorMessage>
      <StepActions onBack={onBack} label="Assign friends" onNext={onNext} />
    </section>
  )
}

export function Avatar({ friend, index }: { friend: Friend; index: number }) {
  const initials = friend.name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase()
  return <span className={`avatar avatar-${index % 6}`} aria-hidden="true">{initials}</span>
}

export function AssignStep({ bill, update, error, onBack, onNext }: {
  bill: Bill
  update: UpdateBill
  error: string
  onBack: () => void
  onNext: () => void
}) {
  const [friendName, setFriendName] = useState('')
  const [nameError, setNameError] = useState('')
  const [expanded, setExpanded] = useState<string[]>([])
  const friendInput = useRef<HTMLInputElement>(null)

  function addFriend(event: FormEvent) {
    event.preventDefault()
    const name = friendName.trim()
    if (!name) return
    if (bill.friends.some(friend => friend.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setNameError('There’s already a friend with that name.')
      return
    }
    const id = makeId()
    update(current => ({
      ...current,
      friends: [...current.friends, { id, name }],
      payerId: current.payerId || id,
    }))
    setFriendName('')
    friendInput.current?.focus()
  }

  function removeFriend(id: string) {
    update(current => {
      const friends = current.friends.filter(friend => friend.id !== id)
      const portions = Object.fromEntries(Object.entries(current.portions).map(([itemId, itemPortions]) => {
        const updated = { ...itemPortions }
        delete updated[id]
        return [itemId, updated]
      }))
      return {
        ...current, friends, portions, paid: [],
        payerId: current.payerId === id ? (friends[0]?.id ?? '') : current.payerId,
        upiId: current.payerId === id ? '' : current.upiId,
      }
    })
  }

  function selectFriend(itemId: string, friendId: string, weight: number) {
    update(current => {
      const people = { ...current.portions[itemId] }
      if (weight > 0) people[friendId] = Math.min(weight, 999)
      else delete people[friendId]
      return { ...current, portions: { ...current.portions, [itemId]: people }, paid: [] }
    })
  }

  function assignEveryone(itemId: string) {
    update(current => ({
      ...current,
      portions: { ...current.portions, [itemId]: Object.fromEntries(current.friends.map(friend => [friend.id, 1])) },
      paid: [],
    }))
  }

  return (
    <section className="panel work-panel">
      <SectionHeading icon={<UsersRound size={22} />} title="BiteSplit?" description="Add your friends, then tap who shared each dish." />
      <form className="friend-form" onSubmit={addFriend}>
        <label className="sr-only" htmlFor="friend-name">Friend’s name</label>
        <input id="friend-name" ref={friendInput} value={friendName} maxLength={34} placeholder="Friend’s name" onChange={event => { setFriendName(event.target.value); setNameError('') }} />
        <button className="button secondary" type="submit" disabled={!friendName.trim()}><UserRoundPlus size={17} /> Add friend</button>
      </form>
      <ErrorMessage>{nameError}</ErrorMessage>
      {!!bill.friends.length && <div className="friend-list" aria-label="Friends on this bill">
        {bill.friends.map((friend, index) => (
          <div key={friend.id} className="friend-tag">
            <Avatar friend={friend} index={index} /><span>{friend.name}</span>
            <button className="icon-button remove" aria-label={`Remove friend ${friend.name}`} onClick={() => removeFriend(friend.id)}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>}
      <div className="assignment-list">
        {bill.items.map(item => {
          const selected = itemPeople(bill, item)
          const weights = bill.portions[item.id] ?? {}
          const showPortions = expanded.includes(item.id)
          return (
            <article className="assignment" key={item.id}>
              <div className="assignment-heading">
                <div><span className="quantity-chip">×{item.quantity}</span><h3>{item.name}</h3></div>
                <strong>{formatMoney(readMoney(item.amount) ?? 0)}</strong>
              </div>
              {bill.friends.length ? <div className="person-chips" aria-label={`Assign ${item.name}`}>
                {bill.friends.map((friend, index) => (
                  <button className={`person-chip ${weights[friend.id] ? 'selected' : ''}`} aria-pressed={!!weights[friend.id]} key={friend.id} onClick={() => selectFriend(item.id, friend.id, weights[friend.id] ? 0 : 1)}>
                    <Avatar friend={friend} index={index} />{friend.name}{weights[friend.id] ? <Check size={14} /> : null}
                  </button>
                ))}
              </div> : <p className="muted assignment-hint">Add a friend to assign this dish.</p>}
              {bill.friends.length > 1 && <div className="assignment-tools">
                <button className="text-button" onClick={() => assignEveryone(item.id)}>Split with everyone</button>
                {selected.length > 1 && <button className="text-button" aria-expanded={showPortions} onClick={() => setExpanded(current => showPortions ? current.filter(id => id !== item.id) : [...current, item.id])}>
                  Adjust portions <ChevronDown size={15} className={showPortions ? 'rotated' : ''} />
                </button>}
              </div>}
              {showPortions && selected.length > 1 && <div className="portion-panel">
                <p>Shares are proportional to the portions below.</p>
                {selected.map(friend => (
                  <div className="portion-row" key={friend.id}>
                    <span>{friend.name}</span>
                    <div className="portion-control">
                      <button className="icon-button" aria-label={`Decrease ${friend.name}’s portions`} disabled={weights[friend.id] <= 1} onClick={() => selectFriend(item.id, friend.id, weights[friend.id] - 1)}><Minus size={15} /></button>
                      <span>{weights[friend.id]}</span>
                      <button className="icon-button" aria-label={`Increase ${friend.name}’s portions`} disabled={weights[friend.id] >= 999} onClick={() => selectFriend(item.id, friend.id, weights[friend.id] + 1)}><Plus size={15} /></button>
                    </div>
                  </div>
                ))}
              </div>}
            </article>
          )
        })}
      </div>
      <ErrorMessage>{error}</ErrorMessage>
      <StepActions onBack={onBack} label="See final split" onNext={onNext} />
    </section>
  )
}

export function SettleStep({ bill, update, shares, onBack, onPayment, onGroupShare, onPaymentStatus, onSave, saved }: {
  bill: Bill
  update: UpdateBill
  shares: Share[]
  onBack: () => void
  onPayment: (friend: Share, mode: PaymentMode) => void
  onGroupShare: () => void
  onPaymentStatus: (friendId: string, paid: boolean) => void
  onSave: () => void
  saved: boolean
}) {
  const [upiError, setUpiError] = useState('')
  const upiInput = useRef<HTMLInputElement>(null)
  const payer = bill.friends.find(friend => friend.id === bill.payerId)

  function requestPayment(share: Share, mode: PaymentMode) {
    if (!payer || !validUpi(bill.upiId)) {
      setUpiError('Enter the payer’s UPI ID, like name@bank, to request a payment.')
      upiInput.current?.focus()
      return
    }
    onPayment(share, mode)
  }

  return (
    <section className="panel work-panel">
      <div className="settle-heading">
        <SectionHeading icon={<Wallet size={22} />} title="Settle up" description="Share requests and mark payments as they arrive." />
        <button className="button secondary" onClick={onGroupShare}><Share2 size={17} /> Share whole split</button>
      </div>
      <div className="payment-fields">
        <label className="field">
          <span>Who paid the bill?</span>
          <select value={bill.payerId} onChange={event => {
            update(current => ({ ...current, payerId: event.target.value, upiId: '', paid: [] }))
            setUpiError('')
          }}>
            {bill.friends.map(friend => <option key={friend.id} value={friend.id}>{friend.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Payer’s UPI ID</span>
          <input ref={upiInput} value={bill.upiId} type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={193} placeholder="name@bank" aria-invalid={!!upiError} onChange={event => {
            update(current => ({ ...current, upiId: event.target.value }))
            setUpiError('')
          }} />
        </label>
      </div>
      <ErrorMessage>{upiError}</ErrorMessage>
      <div className="settlement-list">
        {shares.map((share, index) => {
          const isPayer = share.id === bill.payerId
          const paid = bill.paid.includes(share.id)
          return (
            <article className="settlement-row" key={share.id}>
              <div className="settlement-person">
                <Avatar friend={share} index={index} />
                <div>
                  <h3>{share.name}</h3>
                  {isPayer || !share.total ? <p>{isPayer ? 'Paid the restaurant' : 'Nothing to pay'}</p> : (
                    <span className={`payment-state ${paid ? 'state-paid' : 'state-pending'}`}>
                      {paid ? <Check size={12} /> : <span className="state-dot" />}{paid ? 'Paid' : 'Pending'}
                    </span>
                  )}
                </div>
              </div>
              <strong className="share-total">{formatMoney(share.total)}</strong>
              {!isPayer && share.total > 0 && <div className="settlement-buttons">
                {!paid && <>
                  <button className="button qr-button small" onClick={() => requestPayment(share, 'share')} aria-label={`Share payment for ${share.name}`}><Share2 size={16} /> Share</button>
                  <button className="button secondary small" onClick={() => requestPayment(share, 'qr')} aria-label={`UPI QR for ${share.name}`}><QrCode size={16} /> UPI QR</button>
                </>}
                <button className={`text-button ${paid ? 'paid-text' : ''}`} aria-label={paid ? `Undo payment for ${share.name}` : `Mark ${share.name} paid`} onClick={() => onPaymentStatus(share.id, !paid)}>{paid ? 'Undo' : 'Mark paid'}</button>
              </div>}
              {!!share.lines.length && <details className="share-breakdown">
                <summary>View breakdown <ChevronDown size={13} /></summary>
                <dl>
                  {share.lines.map(line => <div key={line.id}><dt>{line.name}</dt><dd>{formatMoney(line.amount)}</dd></div>)}
                  {share.adjustment !== 0 && <div><dt>Fees &amp; discounts</dt><dd>{formatMoney(share.adjustment)}</dd></div>}
                </dl>
              </details>}
            </article>
          )
        })}
      </div>
      <div className="step-actions">
        <button className="button secondary" onClick={onBack}><ArrowLeft size={17} /> Back</button>
        <button className="button primary" onClick={onSave} disabled={saved}>{saved ? <Check size={17} /> : <Save size={17} />}{saved ? 'Saved on this device' : 'Save split'}</button>
      </div>
    </section>
  )
}
