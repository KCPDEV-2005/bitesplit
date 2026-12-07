import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowUpRight, ChevronDown, Copy, Download, Link, QrCode, ReceiptText, Share2, Smartphone } from 'lucide-react'
import { formatMoney, upiLink } from './bill'
import { canSharePaymentPage, paymentMessage, paymentPageUrl, readPaymentRequest, upiAppLink, upiApps } from './payment'
import type { PaymentRequest } from './payment'

export function PaymentPageLayout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
   return (
    <div className="shared-payment-layout">
      <main className={`payment-page ${wide ? 'group-split-page' : ''}`}>
        <div className="payment-page-brand">
          <span className="brand-icon"><ReceiptText size={23} /></span>
          <span>BiteSplit<span className="brand-period">.</span></span>
        </div>
        {children}
      </main>

      <footer className="app-credit">
        <p>© {new Date().getFullYear()} <strong>BiteSplit</strong></p>
        <p>Built by <strong>Kartik Rathod</strong></p>
      </footer>
    </div>
  )
}

export function UnavailablePaymentPage({ title }: { title: string }) {
  const startPage = new URL(window.location.href)
  startPage.hash = ''
  return (
    <section className="panel payment-page-card invalid-payment">
      <h1>{title}</h1>
      <p>Ask the person who shared the bill to send you a fresh link.</p>
      <a className="button secondary" href={startPage.href}>Open BiteSplit</a>
    </section>
  )
}

export function UpiAppPicker({ request }: { request: PaymentRequest }) {
  const android = /Android/i.test(navigator.userAgent)
  return (
    <details className="upi-app-picker">
      <summary className="button primary pay-with-upi"><Smartphone size={17} /> Choose UPI app <ChevronDown size={17} /></summary>
      <div className="upi-app-list">
        {upiApps.map(app => <a className="button secondary" key={app.name} href={upiAppLink(request, app, android)}>
          {app.name}<ArrowUpRight size={15} />
        </a>)}
        <a className="text-button upi-default" href={upiLink(request.upiId, request.payer, request.amount, request.title)}>Use default UPI app <ArrowUpRight size={15} /></a>
      </div>
      <p className="payment-share-note">If an app won’t open, try Safari or Chrome, use the QR, or enter the UPI ID in your app.</p>
    </details>
  )
}

export function PaymentQr({ request }: { request: PaymentRequest }) {
  const [qr, setQr] = useState('')
  const [failed, setFailed] = useState(false)
  const href = upiLink(request.upiId, request.payer, request.amount, request.title)

  useEffect(() => {
    let active = true
    import('qrcode')
      .then(({ default: qrCode }) => qrCode.toDataURL(href, { width: 420, margin: 4, errorCorrectionLevel: 'M' }))
      .then(url => { if (active) setQr(url) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [href])

  return <>
    <div className="qr-frame">
      {qr ? <img src={qr} alt={`UPI QR for ${formatMoney(request.amount)} to ${request.upiId}`} />
        : <div className="qr-placeholder" role="status"><QrCode size={50} />{failed ? 'QR could not be created.' : 'Creating QR…'}</div>}
    </div>
    <p className="payment-caption">Scan using a UPI app on another device.</p>
    {qr && <a className="button secondary qr-download" href={qr} download="who-had-what-upi.png"><Download size={17} /> Download QR</a>}
  </>
}

export function PaymentSharing({ request }: { request: PaymentRequest }) {
  const [feedback, setFeedback] = useState('')
  const [manualCopy, setManualCopy] = useState('')
  const page = new URL(window.location.href)
  const url = paymentPageUrl(request, page.href)
  const shareable = canSharePaymentPage(page)
  const text = paymentMessage(request)
  const message = shareable ? `${text}\nPay with UPI: ${url}` : text
  const nativeShare = typeof navigator.share === 'function'

  async function copy(value: string, success: string) {
    setManualCopy('')
    setFeedback('')
    try {
      await navigator.clipboard.writeText(value)
      setFeedback(success)
    } catch {
      setManualCopy(value)
      setFeedback('Select the text below and copy it to share.')
    }
  }

  async function share() {
    if (nativeShare) {
      try {
        await navigator.share({ title: `Payment for ${request.title}`, text, ...(shareable ? { url } : {}) })
        return
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return
      }
    }
    await copy(message, 'Payment message copied.')
  }

  return (
    <section className="payment-sharing" aria-label="Share payment request">
      <div className="payment-share-actions">
        <button className="button primary" onClick={() => void share()}>
          {nativeShare ? <Share2 size={17} /> : <Copy size={17} />}
          {nativeShare ? 'Share payment' : 'Copy payment message'}
        </button>
        {shareable ? (
          <button className="button secondary" onClick={() => void copy(url, 'Payment link copied.')}><Link size={17} /> Copy payment link</button>
        ) : (
          <a className="button secondary" href={url} target="_blank" rel="noreferrer">Preview payment page <ArrowUpRight size={16} /></a>
        )}
      </div>
      <p className="payment-share-note">
        {shareable
          ? 'This link uses the current amount. Share a new link if the split changes.'
          : 'Share the message to send the UPI ID and amount. Payment links for friends need a public HTTPS deployment.'}
      </p>
      {manualCopy && <textarea className="copy-payment-text" aria-label="Payment text to copy" value={manualCopy} readOnly onFocus={event => event.currentTarget.select()} />}
      <p className="payment-feedback" role="status">{feedback}</p>
    </section>
  )
}

export function PaymentPage({ hash }: { hash: string }) {
  const [upiFeedback, setUpiFeedback] = useState('')
  const request = readPaymentRequest(hash)

  async function copyUpi(upiId: string) {
    try {
      await navigator.clipboard.writeText(upiId)
      setUpiFeedback('UPI ID copied.')
    } catch {
      setUpiFeedback('Select the UPI ID above to copy it.')
    }
  }

  return (
    <PaymentPageLayout>
      {request ? (
        <section className="panel payment-page-card" aria-labelledby="payment-page-title">
          <header className="payment-page-header">
            <p>{request.title}</p>
            <h1 id="payment-page-title">{request.friend}’s share</h1>
            <strong>{formatMoney(request.amount)}</strong>
          </header>
          <div className="payment-page-body">
            <div className="payee">
              <div><span>Pay to</span><strong>{request.payer}</strong><p>{request.upiId}</p></div>
              <button className="icon-button" aria-label="Copy UPI ID" title="Copy UPI ID" onClick={() => void copyUpi(request.upiId)}><Copy size={19} /></button>
            </div>
            <p className="payment-feedback" role="status">{upiFeedback}</p>
            <UpiAppPicker request={request} />
            <details className="payment-qr-details">
              <summary><QrCode size={17} /> Show UPI QR</summary>
              <PaymentQr request={request} />
            </details>
            <p className="payment-share-note">Check the recipient and amount in your UPI app. If you’ve already paid, check with {request.payer} before paying again.</p>
          </div>
        </section>
      ) : <UnavailablePaymentPage title="Payment link unavailable" />}
    </PaymentPageLayout>
  )
}
