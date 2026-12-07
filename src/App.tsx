import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ArrowRight, ArrowUpRight, Camera, Check, ChevronRight, CircleHelp,
  History, LockKeyhole, PencilLine, Plus, QrCode, ReceiptText, ScanLine, Sparkles,
  Trash2, Upload, Wallet, X,
} from 'lucide-react'
import {
  billAmounts, calculateShares, formatMoney, itemPeople, loadLocal, newBill,
  newItem, paymentProgress, reviewError, sampleBill, writeLocal,
} from './bill'
import type { Bill, SavedBill } from './bill'
import { AssignStep, ErrorMessage, ReviewStep, SectionHeading, SettleStep } from './BillSteps'
import type { PaymentMode, Share, UpdateBill } from './BillSteps'
import { PaymentPage, PaymentQr, PaymentSharing, UpiAppPicker } from './PaymentComponents'
import { GroupSplitPage, GroupSplitSharing, LiveGroupSplitPage } from './GroupSplitComponents'
import { groupSplitSnapshot } from './groupSplit'
import type { GroupSplit } from './groupSplit'
import { hasLiveSplit, publishLiveSplit } from './liveSplit'
import { canSharePaymentPage } from './payment'
import type { PaymentRequest } from './payment'
import { scanReceipt } from './receipt'

const draftKey = 'who-had-what:draft:v1'
const historyKey = 'who-had-what:history:v1'
const steps = ['Add bill', 'Review items', 'Assign friends', 'Settle up']
const photoTypes = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif'
const receiptArt = import.meta.env.BASE_URL + 'receipt-art.webp'
const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' })

function isSameBill(first: Bill | undefined, second: Bill) {
  return !!first && JSON.stringify({ ...first, step: 0 }) === JSON.stringify({ ...second, step: 0 })
}

function Modal({ title, onClose, children, className = '' }: {
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { if (element?.open) element.close() }
  }, [])

  return (
    <dialog ref={dialog} className={`modal ${className}`} aria-labelledby="dialog-title"
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <div className="modal-content">
        <div className="modal-heading"><h2 id="dialog-title">{title}</h2><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={21} /></button></div>
        {children}
      </div>
    </dialog>
  )
}

function PaymentDialog({ request, mode, onClose }: { request: PaymentRequest; mode: PaymentMode; onClose: () => void }) {
  return (
    <Modal title={mode === 'share' ? `Share with ${request.friend}` : `${request.friend}’s payment`} onClose={onClose} className="payment-modal">
      <div className="payment-details">
        <strong>{formatMoney(request.amount)}</strong>
        <p>To {request.payer} <span>·</span> {request.upiId}</p>
      </div>
      {mode === 'qr' ? (
        <div className="payment-qr-panel">
          <PaymentQr request={request} />
          <UpiAppPicker request={request} />
        </div>
      ) : null}
      <PaymentSharing request={request} />
      {mode === 'share' && <details className="payment-qr-details">
        <summary><QrCode size={17} /> Show UPI QR</summary>
        <PaymentQr request={request} />
        <UpiAppPicker request={request} />
      </details>}
    </Modal>
  )
}

function Summary({ bill, shares, onSample, disabled }: { bill: Bill; shares: Share[]; onSample: () => void; disabled: boolean }) {
  const { subtotal, fees, discount, total } = billAmounts(bill)
  const assigned = bill.items.filter(item => itemPeople(bill, item).length > 0).length
  const payments = bill.step === 3 ? paymentProgress(bill, shares) : null

  return (
    <aside className="summary-stack" aria-label="Bill overview">
      <section className="panel summary">
        <h2><Wallet size={20} /> Split summary</h2>
        <dl>
          <div><dt>Bill items</dt><dd>{bill.items.length}</dd></div>
          <div><dt>Friends</dt><dd>{bill.friends.length}</dd></div>
          {bill.step === 2 && <div><dt>Items assigned</dt><dd>{assigned} / {bill.items.length}</dd></div>}
          {(fees > 0 || discount > 0) && <div><dt>Items subtotal</dt><dd>{formatMoney(subtotal)}</dd></div>}
          {fees > 0 && <div><dt>Taxes &amp; fees</dt><dd>{formatMoney(fees)}</dd></div>}
          {discount > 0 && <div><dt>Discount</dt><dd>−{formatMoney(discount)}</dd></div>}
          <div className="summary-total"><dt>Bill total</dt><dd>{formatMoney(total)}</dd></div>
          {payments && <>
            <div><dt>Payments received</dt><dd>{payments.received} / {payments.count}</dd></div>
            <div className="pending"><dt>Left to collect</dt><dd>{formatMoney(payments.remaining)}</dd></div>
          </>}
        </dl>
      </section>
      {bill.step === 0 && (
        <button className="sample-card" onClick={onSample} disabled={disabled}>
          <span className="sample-icon"><Sparkles size={21} /></span>
          <span className="sample-copy"><strong>Try a sample bill</strong><span>See how a ₹1,534 dinner splits.</span></span>
          <ArrowUpRight size={18} className="sample-arrow" />
        </button>
      )}
      {bill.step === 3 && (fees > 0 || discount > 0) && (
        <p className="summary-note">Taxes, fees, and discounts are shared in proportion to each person’s food and drink total.</p>
      )}
    </aside>
  )
}

function BillWorkspace() {
  const [bill, setBill] = useState<Bill>(() => loadLocal(draftKey, newBill()))
  const [history, setHistory] = useState<SavedBill[]>(() => loadLocal(historyKey, []))
  const [view, setView] = useState<'split' | 'history'>('split')
  const [error, setError] = useState('')
  const [scanNote, setScanNote] = useState('')
  const [photo, setPhoto] = useState('')
  const [scanning, setScanning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [help, setHelp] = useState(false)
  const [viewPhoto, setViewPhoto] = useState(false)
  const [payment, setPayment] = useState<{ request: PaymentRequest; mode: PaymentMode } | null>(null)
  const [groupSplit, setGroupSplit] = useState<{ split: GroupSplit; liveUrl: string | null; publishing: boolean; publishFailed: boolean } | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; message: string; label: string; action: () => void } | null>(null)
  const [status, setStatus] = useState('')
  const upload = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const scanController = useRef<AbortController | null>(null)
  const latestSync = useRef(0)
  const location = view === 'history' ? 'history' : `${bill.id}:${bill.step}`
  const previousLocation = useRef(location)
  const main = useRef<HTMLElement>(null)
  const saved = isSameBill(history.find(entry => entry.bill.id === bill.id)?.bill, bill)
  const shares = bill.step === 3 ? calculateShares(bill) : []
  const hasDraft = !!(bill.items.length || bill.friends.length || bill.title.trim())

  useEffect(() => { writeLocal(draftKey, bill) }, [bill])
  useEffect(() => {
    if (previousLocation.current === location) return
    previousLocation.current = location
    main.current?.querySelector<HTMLElement>('h1, .work-panel h2')?.focus({ preventScroll: true })
  }, [location])
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo) }, [photo])
  useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => setStatus(''), 3500)
    return () => window.clearTimeout(timer)
  }, [status])

  const update: UpdateBill = (change) => {
    setBill(change)
    setError('')
  }

  function jump(step: number) {
    update(current => ({ ...current, step }))
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  function loadBill(next: Bill) {
    setBill(next)
    setView('split')
    setPhoto('')
    setError('')
    setScanNote('')
    setStatus('')
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  function replaceDraft(next: Bill, label: string) {
    if (hasDraft && !saved && !isSameBill(next, bill)) {
      setConfirm({
        title: 'Replace this draft?',
        message: 'The current bill has unsaved changes. Continuing will replace the draft on this device.',
        label,
        action: () => loadBill(next),
      })
    } else {
      loadBill(next)
    }
  }

  function goHistory() {
    setView('history')
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  function startManual() {
    if (bill.items.length === 0) update(current => ({ ...current, items: [newItem()] }))
    jump(1)
  }

  async function startScan(file: File) {
    if (!/\.(?:jpe?g|png|webp|heic|heif)$/i.test(file.name) && !(file.type && photoTypes.split(',').includes(file.type))) {
      setError('Choose a JPG, PNG, WebP, or HEIC receipt photo.')
      return
    }
    if (file.size > 24 * 1024 * 1024) {
      setError('Choose a photo smaller than 24 MB.')
      return
    }

    const controller = new AbortController()
    scanController.current = controller
    setError('')
    setScanNote('')
    setScanning(true)
    setProgress(3)
    try {
      const result = await scanReceipt(file, setProgress, controller.signal)
      if (controller.signal.aborted) return
      const next = {
        ...bill, ...result, step: 1,
        items: result.items.length ? result.items : [newItem()],
        portions: {}, paid: [],
      }
      setBill(next)
      setPhoto(URL.createObjectURL(file))
      setScanNote(result.items.length ? '' : 'No line items were recognized. Use the photo to enter the items below.')
      window.scrollTo({ top: 0, behavior: 'instant' })
    } catch {
      if (!controller.signal.aborted) {
        setError('We couldn’t read this photo. Try a clear JPG or PNG, or enter the items manually.')
      }
    } finally {
      if (scanController.current === controller) {
        setScanning(false)
        scanController.current = null
      }
    }
  }

  function chooseReceipt(file?: File) {
    if (!file || scanning) return
    if (bill.items.some(item => item.name.trim() || item.amount.trim())) {
      setConfirm({
        title: 'Scan a new receipt?',
        message: 'A successful scan will replace the items and assignments on this bill.',
        label: 'Scan receipt',
        action: () => { void startScan(file) },
      })
    } else {
      void startScan(file)
    }
  }

  function saveBill(snapshot: Bill, announce = false, sync = true) {
    const storedHistory = loadLocal(historyKey, history)
    const previous = storedHistory.find(entry => entry.bill.id === snapshot.id)
    const next = [
      { bill: snapshot, savedAt: previous?.savedAt ?? new Date().toISOString() },
      ...storedHistory.filter(entry => entry.bill.id !== snapshot.id),
    ]
    if (writeLocal(historyKey, next)) {
      setHistory(next)
      if (announce) setStatus('Split saved to this device.')
      const split = sync && hasLiveSplit(snapshot.id) ? groupSplitSnapshot(snapshot) : null
      if (split) {
        const syncId = ++latestSync.current
        void publishLiveSplit(snapshot.id, split).then(url => {
          if (syncId !== latestSync.current) return
          setStatus(url ? 'Saved. Live group link updated.' : 'Saved on this device. Reopen Share whole split to retry the live update.')
        })
      }
    } else {
      setStatus('Browser storage is unavailable. This split couldn’t be saved.')
    }
  }

  function openPayment(friend: Share, mode: PaymentMode) {
    const payer = bill.friends.find(person => person.id === bill.payerId)
    if (!payer) return
    if (!saved) saveBill(bill)
    setPayment({
      request: {
        friend: friend.name,
        payer: payer.name,
        upiId: bill.upiId.trim(),
        amount: friend.total,
        title: bill.title.trim() || 'Restaurant bill',
      },
      mode,
    })
  }

  async function openGroupShare() {
    const split = groupSplitSnapshot(bill)
    if (!split) {
      setStatus('Choose who paid the bill to share the split.')
      return
    }
    if (!saved) saveBill(bill, false, false)
    const publishing = canSharePaymentPage(new URL(window.location.href))
    setGroupSplit({ split, liveUrl: null, publishing, publishFailed: false })
    if (publishing) {
      ++latestSync.current
      const liveUrl = await publishLiveSplit(bill.id, split, true)
      setGroupSplit(current => current?.split === split ? { split, liveUrl, publishing: false, publishFailed: !liveUrl } : current)
    }
  }

  function setPaymentStatus(friendId: string, paid: boolean) {
    const stored = loadLocal(historyKey, history).find(entry => entry.bill.id === bill.id)?.bill
    const matches = stored && isSameBill({ ...stored, paid: [] }, { ...bill, paid: [] })
    const payments = new Set(matches ? stored.paid : bill.paid)
    if (paid) payments.add(friendId)
    else payments.delete(friendId)
    const next = { ...bill, paid: [...payments] }
    setBill(next)
    writeLocal(draftKey, next)
    saveBill(next, true)
  }

  function deleteBill(entry: SavedBill) {
    setConfirm({
      title: 'Delete this saved split?',
      message: `${entry.bill.title.trim() || 'This bill'} will be removed from your split history on this device.`,
      label: 'Delete split',
      action: () => {
        const next = loadLocal(historyKey, history).filter(item => item.bill.id !== entry.bill.id)
        if (writeLocal(historyKey, next)) {
          setHistory(next)
          setStatus('Split deleted.')
        } else {
          setStatus('Browser storage is unavailable. Try again.')
        }
      },
    })
  }

  function advance() {
    if (bill.step === 1) {
      const validation = reviewError(bill)
      if (validation) { setError(validation); return }
    }
    if (bill.step === 2) {
      if (bill.friends.length < 2) { setError('Add at least two friends to split the bill.'); return }
      if (bill.items.some(item => itemPeople(bill, item).length === 0)) {
        setError('Assign every dish to at least one friend.')
        return
      }
      saveBill({ ...bill, step: 3 })
    }
    jump(bill.step + 1)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-top">
          <button className="brand" disabled={scanning} onClick={() => setView('split')} aria-label="BiteSplit home">
            <span className="brand-icon"><ReceiptText size={24} strokeWidth={2.25} /></span>
            <span>BiteSplit<span className="brand-period">.</span></span>
          </button>
          <button className="icon-button mobile-help" aria-label="How it works" onClick={() => setHelp(true)}><CircleHelp size={21} /></button>
        </div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          <button className={view === 'split' ? 'active' : ''} aria-current={view === 'split' ? 'page' : undefined} disabled={scanning} onClick={() => replaceDraft(newBill(), 'Start new split')}><Plus size={19} /> New split</button>
          <button className={view === 'history' ? 'active' : ''} aria-current={view === 'history' ? 'page' : undefined} disabled={scanning} onClick={goHistory}><History size={18} /> Split history</button>
        </nav>
        <div className="sidebar-privacy">
          <span className="privacy-icon"><LockKeyhole size={16} /></span>
          <div><strong>Private by design</strong><p>Receipts and split history stay on this device.</p></div>
        </div>
      </aside>

      <main ref={main} className="main">
        <div className="main-inner">
          <header className="topbar">
            <div className="breadcrumb"><span>Bills</span><ChevronRight size={15} /><strong>{view === 'split' ? 'New split' : 'Split history'}</strong></div>
            <div className="topbar-actions">
              {view === 'split' && bill.step > 0 && <button className="text-button start-over" disabled={scanning} onClick={() => replaceDraft(newBill(), 'Start new split')}><Plus size={16} /> Start new</button>}
              <button className="button help-button" onClick={() => setHelp(true)}><CircleHelp size={17} /> How it works</button>
            </div>
          </header>

          {view === 'split' ? <>
            {bill.step === 0 && <section className="hero" aria-labelledby="hero-title">
              <div className="hero-art" aria-hidden="true"><div className="hero-rings" /><img src={receiptArt} alt="" /></div>
              <div className="hero-copy">
                <h1 id="hero-title" tabIndex={-1}>Split the bill.<br /><span>Keep the peace.</span></h1>
                <p>Scan a receipt, pick BiteSplit, and settle up fairly.</p>
              </div>
            </section>}

            <div className={`flow ${bill.step === 0 ? 'with-hero' : ''}`}>
              <nav className="stepper" aria-label="Bill splitting steps">
                <ol>
                  {steps.map((label, index) => (
                    <li key={label} className={`step ${index === bill.step ? 'current' : ''} ${index < bill.step ? 'complete' : ''}`}>
                      <button type="button" disabled={index >= bill.step || scanning} aria-current={index === bill.step ? 'step' : undefined} onClick={() => jump(index)}>
                        <span className="step-number">{index < bill.step ? <Check size={15} strokeWidth={2.6} /> : index + 1}</span>
                        <span className="step-label">{label}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </nav>
              <div className="workspace-grid">
                {bill.step === 0 && <section className="panel work-panel upload-panel">
                  <SectionHeading icon={<ScanLine size={23} />} title="Add your bill" description="Upload a photo of your receipt to get started." />
                  <input ref={upload} type="file" className="hidden-input" accept={photoTypes} aria-label="Choose a receipt file" onChange={event => {
                    chooseReceipt(event.target.files?.[0])
                    event.target.value = ''
                  }} />
                  <input ref={camera} type="file" className="hidden-input" accept="image/*" capture="environment" aria-label="Take a receipt photo" onChange={event => {
                    chooseReceipt(event.target.files?.[0])
                    event.target.value = ''
                  }} />
                  <div className={`dropzone ${dragging ? 'dragging' : ''}`}
                    onDragOver={event => { event.preventDefault(); if (!scanning) setDragging(true) }}
                    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }}
                    onDrop={event => { event.preventDefault(); setDragging(false); chooseReceipt(event.dataTransfer.files[0]) }}>
                    <span className="dropzone-icon"><Camera size={27} strokeWidth={1.85} /></span>
                    {scanning ? <div className="scan-progress" role="status">
                      <h3>Reading your receipt…</h3>
                      <p>Keep this tab open while we find the items.</p>
                      <progress value={progress} max={100} aria-label="Receipt scan progress" />
                      <button className="text-button" onClick={() => scanController.current?.abort()}>Cancel scan</button>
                    </div> : <>
                      <h3>Drop a receipt here</h3>
                      <p>JPG, PNG, WebP, or HEIC up to 24 MB</p>
                      <div className="upload-buttons">
                        <button className="button primary" onClick={() => upload.current?.click()}><Upload size={17} /> Upload receipt</button>
                        <button className="button secondary camera-button" aria-label="Use camera" title="Use camera" onClick={() => camera.current?.click()}><Camera size={19} /><span>Camera</span></button>
                      </div>
                    </>}
                  </div>
                  <ErrorMessage>{error}</ErrorMessage>
                  <div className="manual-row"><button className="text-button manual-button" disabled={scanning} onClick={startManual}><PencilLine size={16} />{bill.items.length ? 'Continue editing items' : 'Enter items manually'}<ArrowRight size={15} /></button></div>
                </section>}
                {bill.step === 1 && <ReviewStep bill={bill} update={update} error={error} photo={photo} scanNote={scanNote} onPhoto={() => setViewPhoto(true)} onBack={() => jump(0)} onNext={advance} />}
                {bill.step === 2 && <AssignStep bill={bill} update={update} error={error} onBack={() => jump(1)} onNext={advance} />}
                {bill.step === 3 && <SettleStep bill={bill} update={update} shares={shares} onBack={() => jump(2)} onPayment={openPayment} onGroupShare={openGroupShare} onPaymentStatus={setPaymentStatus} onSave={() => saveBill(bill, true)} saved={saved} />}
                <Summary bill={bill} shares={shares} onSample={() => replaceDraft(sampleBill(), 'Try sample bill')} disabled={scanning} />
              </div>
              <div className="mobile-flow-footer">
                <span><LockKeyhole size={13} /> Stored on this device</span>
                {bill.step > 0 && <button className="text-button start-over" onClick={() => replaceDraft(newBill(), 'Start new split')}><Plus size={15} /> Start new</button>}
              </div>
            </div>
          </> : <section className="panel work-panel history-panel">
            <SectionHeading icon={<History size={22} />} title="Split history" description="Open a saved bill to review shares or track who’s paid." />
            {!history.length ? <div className="history-empty">
              <span className="dropzone-icon"><ReceiptText size={27} /></span>
              <h3>No saved splits yet</h3>
              <p>Complete a split and it’ll be saved here automatically.</p>
              <button className="button primary" onClick={() => setView('split')}><Plus size={17} /> {hasDraft ? 'Continue current split' : 'Create a split'}</button>
            </div> : <div className="history-list">
              {history.map(entry => {
                const payments = paymentProgress(entry.bill)
                return <div className="history-row" key={entry.bill.id}>
                  <button className="history-open" onClick={() => replaceDraft(entry.bill, 'Open saved split')}>
                    <span className="icon-tile"><ReceiptText size={20} /></span>
                    <span className="history-title"><strong>{entry.bill.title.trim() || 'Untitled bill'}</strong><span>{dateFormat.format(new Date(entry.savedAt))} · {payments.pending ? `${payments.pending} pending` : 'Settled'}</span></span>
                    <strong className="history-total">{formatMoney(billAmounts(entry.bill).total)}</strong>
                    <ChevronRight size={18} />
                  </button>
                  <button className="icon-button remove" aria-label={`Delete saved split ${entry.bill.title.trim() || 'Untitled bill'}`} onClick={() => deleteBill(entry)}><Trash2 size={17} /></button>
                </div>
              })}
            </div>}
          </section>}
          
        </div>
         <footer className="app-credit">
          <p>© {new Date().getFullYear()} <strong>BiteSplit</strong></p>
          <p>Built by <strong>Kartik Rathod</strong></p>
        </footer>
      </main>

      <div className="status-region" role="status" aria-live="polite">{status && <div className="toast">{status}</div>}</div>

      {help && <Modal title="How it works" onClose={() => setHelp(false)}>
        <ol className="help-list">
          <li><span>1</span><div><strong>Add your receipt</strong><p>Take a photo, upload one, or type the bill in by hand.</p></div></li>
          <li><span>2</span><div><strong>Review the items</strong><p>Check quantities and prices and add any fees or discounts.</p></div></li>
          <li><span>3</span><div><strong>Tap who shared each dish</strong><p>Share a dish equally or adjust portions when someone had more.</p></div></li>
          <li><span>4</span><div><strong>Settle up with UPI</strong><p>Share the whole split or send individual requests. Mark payments as they arrive.</p></div></li>
        </ol>
        <button className="button primary modal-done" onClick={() => setHelp(false)}>Got it</button>
      </Modal>}
      {confirm && <Modal title={confirm.title} onClose={() => setConfirm(null)}>
        <p className="modal-description">{confirm.message}</p>
        <div className="modal-actions"><button className="button secondary" onClick={() => setConfirm(null)}>Cancel</button><button className="button primary" onClick={() => { const action = confirm.action; setConfirm(null); action() }}>{confirm.label}</button></div>
      </Modal>}
      {viewPhoto && <Modal title="Original receipt" onClose={() => setViewPhoto(false)} className="photo-modal"><img src={photo} alt="Original uploaded restaurant receipt" /></Modal>}
      {payment && <PaymentDialog request={payment.request} mode={payment.mode} onClose={() => setPayment(null)} />}
      {groupSplit && <Modal title="Share whole split" onClose={() => setGroupSplit(null)}><GroupSplitSharing {...groupSplit} /></Modal>}
    </div>
  )
}

export default function App() {
  const [hash, setHash] = useState(window.location.hash)
  useEffect(() => {
    function onHashChange() { setHash(window.location.hash) }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  if (/^#split(?:=|&|$)/.test(hash)) return <GroupSplitPage key={hash} hash={hash} />
  if (hash.startsWith('#live=')) return <LiveGroupSplitPage key={hash} id={hash.slice(6)} />
  if (/^#pay(?:=|&|$)/.test(hash)) return <PaymentPage key={hash} hash={hash} />
  return <BillWorkspace />
}
