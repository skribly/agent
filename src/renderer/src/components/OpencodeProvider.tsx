/*
 * The OpenCode provider section in Settings: set up an OpenAI-compatible provider (name, API address, the name of the
 * environment variable that holds the key, the models) so OpenCode can use other models. The preview shows the file and
 * the exact entry first; only the confirmed button writes it. The key itself is never typed here or written anywhere.
 */

import { useEffect, useState } from 'react'
import type { OpencodeProviderInput, OpencodeProviderState } from '@shared/opencode-provider'
import { cleanModels } from '@shared/opencode-provider'
import { Button } from '@skribly/ui/actions'
import { Input } from '@skribly/ui/forms'
import { api } from '../lib/api'
import { attempt } from '../store/app'
import { Modal } from './ui'

const EMPTY = { id: '', name: '', baseUrl: '', apiKeyEnv: '', models: '' }

export function OpencodeProvider() {
  const [state, setState] = useState<OpencodeProviderState>()
  const [form, setForm] = useState(EMPTY)
  const input = (): OpencodeProviderInput => ({ ...form, models: cleanModels(form.models) })
  useEffect(() => {
    void api.opencodeProvider('list').then(setState, () => undefined)
  }, [])
  const set = (patch: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...patch }))
  const preview = () => attempt(async () => setState(await api.opencodeProvider('preview', input())))
  const apply = () =>
    attempt(async () => {
      setState(await api.opencodeProvider('apply', input()))
      setForm(EMPTY)
    }, 'Dostawca zapisany w konfiguracji OpenCode.')
  const remove = (id: string) =>
    attempt(
      async () => setState(await api.opencodeProvider('remove', { id })),
      'Dostawca usunięty z konfiguracji OpenCode.'
    )
  return (
    <div className="card col" style={{ gap: 10, padding: 16 }}>
      <h3>Inne modele przez OpenCode</h3>
      <div className="tiny muted">
        Dodaje do konfiguracji OpenCode dostawcę zgodnego z API OpenAI. Klucza nie wpisujesz tutaj: podajesz nazwę
        zmiennej środowiskowej, a OpenCode czyta jej wartość przy starcie.
      </div>
      <div className="grid cols-2" style={{ gap: 10 }}>
        <label className="field">
          <span>Identyfikator</span>
          <Input placeholder="np. moj-dostawca" value={form.id} onChange={(e) => set({ id: e.target.value })} />
        </label>
        <label className="field">
          <span>Nazwa w OpenCode</span>
          <Input value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="field">
          <span>Adres API</span>
          <Input
            placeholder="https://api.example.com/v1"
            value={form.baseUrl}
            onChange={(e) => set({ baseUrl: e.target.value })}
          />
        </label>
        <label className="field">
          <span>Zmienna środowiskowa z kluczem</span>
          <Input
            placeholder="np. EXAMPLE_API_KEY (puste = bez klucza)"
            value={form.apiKeyEnv}
            onChange={(e) => set({ apiKeyEnv: e.target.value })}
          />
        </label>
      </div>
      <label className="field">
        <span>Modele (po przecinku)</span>
        <Input placeholder="model-a, model-b" value={form.models} onChange={(e) => set({ models: e.target.value })} />
      </label>
      <div className="row">
        <Button variant="outline" onPress={() => void preview()}>
          Podgląd zmiany
        </Button>
      </div>
      {state?.providers.length ? (
        <div className="col" style={{ gap: 4 }}>
          {state.providers.map((p) => (
            <div key={p.id} className="row" style={{ gap: 8 }}>
              <code>{p.id}</code>
              <span className="small grow ellipsis">
                {p.baseUrl} · {p.models.join(', ')}
              </span>
              {p.owned ? (
                <Button variant="outline" size="sm" onPress={() => void remove(p.id)}>
                  Usuń
                </Button>
              ) : (
                <span className="tiny muted">dodany poza Skribly</span>
              )}
            </div>
          ))}
        </div>
      ) : null}
      {state?.preview && (
        <Modal
          title="Zapisać dostawcę w konfiguracji OpenCode?"
          onClose={() => setState((s) => (s ? { ...s, preview: undefined } : s))}
          footer={
            <>
              <Button variant="outline" onPress={() => setState((s) => (s ? { ...s, preview: undefined } : s))}>
                Anuluj
              </Button>
              <Button onPress={() => void apply()}>Zapisz w pliku</Button>
            </>
          }
        >
          <div className="col small" style={{ gap: 8 }}>
            <span>
              Plik: <code>{state.file}</code> {state.exists ? '' : '(powstanie nowy)'}. Przed zmianą powstaje jego kopia
              w folderze danych Skribly. {state.preview.replaces ? 'Zastępuje wpis o tym identyfikatorze.' : ''}
            </span>
            <pre style={{ whiteSpace: 'pre-wrap' }}>{state.preview.entry}</pre>
          </div>
        </Modal>
      )}
    </div>
  )
}
