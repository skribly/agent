/*
 * The dialog of store/hand-over.ts: a text on its way to an agent holds a key. It names each kind that was found with a
 * masked value, says that nothing was sent yet, and sends only after an explicit choice, for this one text. Closing it
 * in any way sends nothing. A text over the length limit is checked at its start only, and the dialog says so, also when
 * no key was found there. It is mounted once in every window that can hand a text over.
 */
import { Button } from '@skribly/ui/actions'
import { useHandOver } from '../store/hand-over'
import { Modal } from './ui'

const KIND: Record<string, string> = { PRIVATE_KEY: 'Klucz prywatny', SERVICE_ACCOUNT: 'Konto usługi (JSON)' }

export function HandOverNotice() {
  const ask = useHandOver((s) => s.ask)
  if (!ask) return null
  const keys = ask.keys.filter((key) => key.label !== 'UNCHECKED')
  const unchecked = keys.length < ask.keys.length
  return (
    <Modal
      title={keys.length ? 'W tekście jest klucz' : 'Tekst nie został cały sprawdzony'}
      onClose={() => ask.answer(false)}
      footer={
        <>
          <Button variant="danger" onPress={() => ask.answer(true)}>
            Wyślij mimo to
          </Button>
          <Button onPress={() => ask.answer(false)}>Nie wysyłaj</Button>
        </>
      }
    >
      <div className="col" style={{ gap: 10 }}>
        {keys.length ? (
          <>
            <p style={{ margin: 0 }}>Nic nie zostało jeszcze wysłane. Razem z tekstem agent dostałby:</p>
            <ul className="hand-over-keys" aria-label="Znalezione klucze">
              {keys.map((key) => (
                <li key={`${key.label} ${key.masked}`}>
                  {KIND[key.label] ? <span>{KIND[key.label]}</span> : <code>{key.label}</code>}{' '}
                  {key.masked && <code className="muted">{key.masked}</code>}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p style={{ margin: 0 }}>Nic nie zostało jeszcze wysłane.</p>
        )}
        {unchecked && (
          <p style={{ margin: 0 }}>
            Tekst jest bardzo długi, więc sprawdzony został tylko jego początek. W reszcie też może być klucz.
          </p>
        )}
        <p className="muted small" style={{ margin: 0 }}>
          Zgoda dotyczy tylko tej jednej wiadomości.
        </p>
      </div>
    </Modal>
  )
}
