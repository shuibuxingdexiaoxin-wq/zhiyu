import { useState } from 'react'
import { Check, Search, ShieldCheck } from 'lucide-react'
import { type Pref, type ModelInfo } from './data'

export const providerLabel = (info: ModelInfo) => (info.until ? '阿里云百炼' : info.provider)

export function selectModel(p: Pref, info: ModelInfo) {
  const { provider, model, vision } = info
  return {
    provider,
    models: { ...p.models, [provider]: model },
    vision: { ...p.vision, [provider]: vision },
    rates: p.models[provider] === model && !info.until ? p.rates : { ...p.rates, [provider]: [0, 0] },
  }
}

export function ModelList({
  p,
  list,
  choose,
}: {
  p: Pref
  list: ModelInfo[]
  choose: (info: ModelInfo) => void
}) {
  const [query, setQuery] = useState('')
  const trial = list.find((m) => m.until)
  const matches = list.filter((m) =>
    (m.model + ' ' + providerLabel(m) + ' ' + m.provider + ' ' + (m.vision ? '图文 看图' : '文字'))
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  return (
    <div className="catalog">
      {trial && (
        <div className="trial-note">
          <ShieldCheck />
          <div>
            <b>百炼试用 · {list.filter((m) => !m.blocked).length} 个可选</b>
            <small>
              {trial.pairing ? '云端' : '本机'}设定 {trial.until}{' '}
              零点停用（北京时间）。额度以百炼为准，请保持「用完即停」开启。不会自动换模型。
            </small>
          </div>
        </div>
      )}
      {list.length > 1 && (
        <label className="catalog-search">
          <Search />
          <input
            type="search"
            aria-label="搜索模型"
            placeholder="搜索模型名称或能力"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      <div className="catalog-results">
        {matches.map((m) => {
          const current = m.provider === p.provider && p.models[m.provider] === m.model
          return (
            <button
              type="button"
              key={m.provider + '/' + m.model}
              aria-pressed={current}
              disabled={!!m.blocked}
              onClick={() => choose(m)}
            >
              <div>
                <strong>{m.model}</strong>
                <small>
                  {providerLabel(m)} · {m.blocked || (m.vision ? '文字与图片' : '仅文字')}
                </small>
              </div>
              {current && !m.blocked && <Check />}
            </button>
          )
        })}
        {!matches.length && (
          <p>{list.length ? '没有匹配的模型，请换个关键词。' : '连接转发服务后，这里会列出可选模型。'}</p>
        )}
      </div>
    </div>
  )
}
