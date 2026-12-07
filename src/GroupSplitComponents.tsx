import { useEffect, useState } from 'react'
import { ArrowUpRight, Check, Copy, Link, MessageCircle } from 'lucide-react'
import { formatMoney } from './bill'
import { groupAmounts, groupSplitMessage, groupSplitUrl, groupStatus, readGroupSplit, whatsappShareUrl } from './groupSplit'
import type { GroupSplit } from './groupSplit'
import { canSharePaymentPage, paymentPageUrl } from './payment'
import { PaymentPageLayout, UnavailablePaymentPage } from './PaymentComponents'
import { fetchLiveSplit } from './liveSplit'

export function GroupSplitSharing({ split, liveUrl, publishing, publishFailed }: {
  split: GroupSplit
  liveUrl: string | null
  publishing: boolean
  publishFailed: boolean
}) {
  const [feedback, setFeedback] = useState('')
  const [manualCopy, setManualCopy] = useState('')
  const page = new URL(window.location.href)
  const groupUrl = groupSplitUrl(split, page.href)
  const publicUrl = canSharePaymentPage(page) ? liveUrl ?? groupUrl : null
  const summary = groupSplitMessage(split)
  const message = publicUrl ? `${summary}\n\nView the split and payment options: ${publicUrl}` : summary
  const fullWhatsAppUrl = whatsappShareUrl(message)
  const whatsappUrl = fullWhatsAppUrl.length <= 8192 ? fullWhatsAppUrl
    : publicUrl ? whatsappShareUrl(`${split.title}\nView the full split: ${publicUrl}`) : null
  const { total, pending } = groupAmounts(split)

  async function copy(text: string, success: string) {
    setManualCopy('')
    try {
      await navigator.clipboard.writeText(text)
      setFeedback(success)
    } catch {
      setManualCopy(text)
      setFeedback('Select the text below and copy it to share.')
    }
  }

  return (
    <section className="group-sharing" aria-label="Share your group split">
      <dl className="group-share-total">
        <div><dt>Bill total</dt><dd>{formatMoney(total)}</dd></div>
        <div><dt>Left to collect</dt><dd>{formatMoney(pending)}</dd></div>
      </dl>
      {!publishing && whatsappUrl && whatsappUrl.length <= 8192 ? (
        <a className="button whatsapp-share" href={whatsappUrl} target="_blank" rel="noreferrer"><MessageCircle size={19} /> Share to WhatsApp <ArrowUpRight size={16} /></a>
      ) : null}
      <div className="payment-share-actions">
        <button className="button secondary" disabled={publishing} onClick={() => void copy(message, 'Split summary copied.')}><Copy size={16} /> Copy summary</button>
        {publishing ? null : publicUrl ? (
          <button className="button secondary" onClick={() => void copy(publicUrl, 'Group link copied.')}><Link size={16} /> {liveUrl ? 'Copy live group link' : 'Copy group link'}</button>
        ) : groupUrl ? (
          <a className="button secondary" href={groupUrl} target="_blank" rel="noreferrer">Preview group page <ArrowUpRight size={16} /></a>
        ) : null}
      </div>
      <p className="payment-share-note" role="status">
        {publishing ? 'Preparing the live group link…'
          : liveUrl ? 'Anyone with this link can see the latest shared payment statuses.'
          : publishFailed && publicUrl ? 'Live sharing is unavailable. This link shows a snapshot of the current split.'
          : publicUrl ? 'The group link shows payment statuses at the time you share it.'
          : groupUrl ? 'The summary works in WhatsApp now. Group payment links need a public HTTPS deployment.'
          : 'Copy the full summary to share this split.'}
      </p>
      {pending > 0 && !split.upiId && <p className="payment-share-note">Add the payer’s UPI ID in Settle up to include payment options.</p>}
      <details className="group-message-preview">
        <summary>Preview summary</summary>
        <p>{summary}</p>
      </details>
      {manualCopy && <textarea className="copy-payment-text" aria-label="Split text to copy" value={manualCopy} readOnly onFocus={event => event.currentTarget.select()} />}
      <p className="payment-feedback" role="status">{feedback}</p>
    </section>
  )
}

export function GroupSplitPage({ hash }: { hash: string }) {
  const split = readGroupSplit(hash)
  if (!split) return <PaymentPageLayout><UnavailablePaymentPage title="Group split unavailable" /></PaymentPageLayout>
  return <GroupSplitView split={split} />
}

export function LiveGroupSplitPage({ id }: { id: string }) {
  const [split, setSplit] = useState<GroupSplit | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable' | 'offline'>('loading')

  useEffect(() => {
    const controller = new AbortController()
    let loading = false

    async function refresh() {
      if (loading || controller.signal.aborted) return
      loading = true
      try {
        const result = await fetchLiveSplit(id, controller.signal)
        if (controller.signal.aborted) return
        setSplit(result)
        setState(result ? 'ready' : 'unavailable')
      } catch {
        if (!controller.signal.aborted) setState('offline')
      } finally {
        loading = false
      }
    }

    function refreshIfVisible() {
      if (document.visibilityState === 'visible') void refresh()
    }

    void refresh()
    const timer = window.setInterval(refreshIfVisible, 20000)
    document.addEventListener('visibilitychange', refreshIfVisible)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshIfVisible)
    }
  }, [id])

  if (split) return <GroupSplitView split={split} live offline={state === 'offline'} />
  if (state === 'unavailable') return <PaymentPageLayout><UnavailablePaymentPage title="Group split unavailable" /></PaymentPageLayout>
  return <PaymentPageLayout><p className="panel invalid-payment" role="status">{state === 'offline' ? 'Can’t reach the live split. Retrying…' : 'Loading the group split…'}</p></PaymentPageLayout>
}

function GroupSplitView({ split, live = false, offline = false }: { split: GroupSplit; live?: boolean; offline?: boolean }) {
  const { total, pending } = groupAmounts(split)
  const payer = split.members[split.payer]
  const page = window.location.href
  return (
    <PaymentPageLayout wide>
      <section className="panel payment-page-card" aria-labelledby="group-split-title">
        <header className="payment-page-header">
          <p>Group split</p>
          <h1 id="group-split-title">{split.title}</h1>
          <strong>{formatMoney(total)}</strong>
        </header>
        <div className="payment-page-body">
          <div className="group-pending"><span>Left to collect</span><strong>{formatMoney(pending)}</strong></div>
          <ul className="shared-split-members" aria-label="Everyone’s share">
            {split.members.map((member, index) => {
              const isPayer = index === split.payer
              const status = groupStatus(member, isPayer)
              const request = { friend: member.name, payer: payer.name, upiId: split.upiId, amount: member.amount, title: split.title }
              return (
                <li key={index} className="shared-split-member">
                  <div className="group-member-name">
                    <h2>{member.name}</h2>
                    <span className={`payment-state ${status === 'Pending' ? 'state-pending' : 'state-paid'}`}>
                      {status === 'Pending' ? <span className="state-dot" /> : <Check size={12} />}{status}
                    </span>
                  </div>
                  <strong>{formatMoney(member.amount)}</strong>
                  {status === 'Pending' && split.upiId && (
                    <a className="button small qr-button" href={paymentPageUrl(request, page)} aria-label={`Payment options for ${member.name}`}>Pay share <ArrowUpRight size={15} /></a>
                  )}
                </li>
              )
            })}
          </ul>
          {pending > 0 && !split.upiId && <p className="payment-share-note">Ask {payer.name} for their UPI ID.</p>}
          <p className="payment-share-note">
            {offline ? 'Connection lost. Showing the last loaded statuses.' : live ? 'Payment statuses update when the organizer marks a payment.' : 'Payment statuses reflect when this split was shared.'}
            {' '}Check with {payer.name} before paying again.
          </p>
        </div>
      </section>
    </PaymentPageLayout>
  )
}
