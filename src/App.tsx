import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { DraftSnapshot, DraftState, Hero, MatchScore, Matchup, MatchupHistoryEntry, Phase, Role, RoundSummary, Side, Turn } from './draft'
import { PRE_BANS_PER_SIDE } from './draft'
import { canPostBanHero, getHeroCooldowns, isProtectedPick, pickAvailabilityRound, pickCooldownRounds, summarizeRound } from './draftRules'
import type { HeroCooldown } from './draftRules'
import { useLiveRoom } from './useLiveRoom'
import { LiveRoomPanel, RoundTimer } from './LiveRoomPanel'
import './App.css'

const SpectatorContext = createContext(false)

const assetPath = (file: string) => `${import.meta.env.BASE_URL}assets/e7/${file}`
const elementIcons: Record<string, string> = {
  All: 'cm_icon_etcall.png',
  Fire: 'cm_icon_profire.png',
  Ice: 'cm_icon_proice.png',
  Earth: 'cm_icon_prowind.png',
  Light: 'cm_icon_prolight.png',
  Dark: 'cm_icon_prodark.png',
}
const roleIcons: Record<string, string> = {
  All: 'cm_icon_role_main.png',
  Knight: 'cm_icon_role_knight_b.png',
  Thief: 'cm_icon_role_assassin_b.png',
  Warrior: 'cm_icon_role_warrior_b.png',
  Mage: 'cm_icon_role_mage_b.png',
  'Soul Weaver': 'cm_icon_role_manauser_b.png',
  Ranger: 'cm_icon_role_ranger_b.png',
}
const elementOrder = ['Fire', 'Ice', 'Earth', 'Light', 'Dark']

const starterHeroes: Hero[] = [
  { name: 'Zio', short: 'Z', role: 'Mage', element: 'Dark', tone: 'violet', id: 'c1133' },
  { name: 'Ran', short: 'R', role: 'Thief', element: 'Ice', tone: 'ice', id: 'c1118' },
  { name: 'Nahkwol', short: 'N', role: 'Mage', element: 'Dark', tone: 'rose', id: 'c1151' },
  { name: 'Harseti', short: 'H', role: 'Knight', element: 'Dark', tone: 'gold' },
  { name: 'Briar Witch Iseria', short: 'I', role: 'Ranger', element: 'Dark', tone: 'crimson', id: 'c2024' },
  { name: 'Sea Phantom Politis', short: 'P', role: 'Mage', element: 'Ice', tone: 'aqua', id: 'c2112' },
  { name: 'Conqueror Lilias', short: 'L', role: 'Warrior', element: 'Fire', tone: 'amber', id: 'c2089' },
  { name: 'Belian', short: 'B', role: 'Knight', element: 'Light', tone: 'mint', id: 'c1117' },
  { name: 'Arowell', short: 'A', role: 'Knight', element: 'Light', tone: 'blue', id: 'c3004' },
  { name: 'Mediator Kawerik', short: 'K', role: 'Warrior', element: 'Dark', tone: 'slate', id: 'c2073' },
  { name: 'Lua', short: 'L', role: 'Thief', element: 'Ice', tone: 'sky', id: 'c1126' },
  { name: 'Ainos', short: 'A', role: 'Soul Weaver', element: 'Ice', tone: 'pink', id: 'c3105' },
  { name: 'Dilibet', short: 'D', role: 'Warrior', element: 'Light', tone: 'violet' },
  { name: 'Ruele of Light', short: 'R', role: 'Soul Weaver', element: 'Light', tone: 'cream', id: 'c1022' },
  { name: 'Politis', short: 'P', role: 'Mage', element: 'Fire', tone: 'orange', id: 'c1112' },
  { name: 'Vildred', short: 'V', role: 'Thief', element: 'Earth', tone: 'green', id: 'c1007' },
  { name: 'Abyssal Yufine', short: 'Y', role: 'Warrior', element: 'Dark', tone: 'purple', id: 'c2016' },
  { name: 'Navy Captain Landy', short: 'L', role: 'Ranger', element: 'Ice', tone: 'navy', id: 'c2109' },
]
const roles: Role[] = ['All', 'Knight', 'Soul Weaver', 'Mage', 'Ranger', 'Thief', 'Warrior']
const elements = ['All', 'Fire', 'Ice', 'Earth', 'Light', 'Dark']
const roleNames: Record<string, Exclude<Role, 'All'>> = { knight: 'Knight', manauser: 'Soul Weaver', mage: 'Mage', ranger: 'Ranger', assassin: 'Thief', warrior: 'Warrior' }
const elementNames: Record<string, string> = { wind: 'Earth', fire: 'Fire', ice: 'Ice', light: 'Light', dark: 'Dark' }

function createDraft(preBanCount: number): DraftState {
  return { preBan: { blue: Array(preBanCount).fill(null), red: Array(preBanCount).fill(null) }, picks: { blue: Array(5).fill(null), red: Array(5).fill(null) }, postBan: { blue: null, red: null } }
}

function createTurns(preBanCount: number, firstPickSide: Side = 'blue'): Turn[] {
  const preBan = (['blue', 'red'] as Side[]).flatMap((side) => Array.from({ length: preBanCount }, (_, index) => ({ phase: 'preban' as const, side, index })))
  const secondPickSide = firstPickSide === 'blue' ? 'red' : 'blue'
  const pickSequence: Side[] = [firstPickSide, secondPickSide, secondPickSide, firstPickSide, firstPickSide, secondPickSide, secondPickSide, firstPickSide, firstPickSide, secondPickSide]
  const pickSeen: Record<Side, number> = { blue: 0, red: 0 }
  const picks = pickSequence.map((side) => ({ phase: 'pick' as const, side, index: pickSeen[side]++ }))
  return [...preBan, ...picks, { phase: 'postban', side: 'blue', index: 0 }, { phase: 'postban', side: 'red', index: 0 }]
}

function App() {
  const [gameNumber, setGameNumber] = useState(1)
  const [pairIndex, setPairIndex] = useState(0)
  const [role, setRole] = useState<Role>('All')
  const [element, setElement] = useState('All')
  const [query, setQuery] = useState('')
  const [availableOnly, setAvailableOnly] = useState(false)
  const [mobileView, setMobileView] = useState<'pool' | 'teams'>('pool')
  const [rosterStatus, setRosterStatus] = useState<'loading' | 'ready' | 'fallback'>('loading')
  const [rosterAttempt, setRosterAttempt] = useState(0)
  const searchInput = useRef<HTMLInputElement>(null)
  const [heroes, setHeroes] = useState<Hero[]>(starterHeroes)
  const [draft, setDraft] = useState<DraftState>(() => createDraft(PRE_BANS_PER_SIDE))
  const [activeTurn, setActiveTurn] = useState(0)
  const [banHistory, setBanHistory] = useState<Hero[]>([])
  const [previousRoundSummaries, setPreviousRoundSummaries] = useState<RoundSummary[]>([])
  const cooldowns = useMemo(() => getHeroCooldowns(previousRoundSummaries, gameNumber), [previousRoundSummaries, gameNumber])
  const cooldownByName = useMemo(() => new Map(cooldowns.map((cooldown) => [cooldown.hero.name, cooldown])), [cooldowns])
  const lockedHeroes = useMemo(() => cooldowns.map(({ hero }) => hero.name), [cooldowns])
  const persistentBans = useMemo(() => [...new Set([...banHistory.map((hero) => hero.name), ...lockedHeroes])], [banHistory, lockedHeroes])
  const [matchups, setMatchups] = useState<Matchup[]>(() => Array.from({ length: 5 }, () => ({ blue: '', red: '' })))
  const [matchScores, setMatchScores] = useState<MatchScore[]>(() => Array.from({ length: 5 }, () => ({ blue: 0, red: 0 })))
  const [matchupHistory, setMatchupHistory] = useState<MatchupHistoryEntry[]>([])
  const [roundWinner, setRoundWinner] = useState<Side | null>(null)
  const [firstPickSide, setFirstPickSide] = useState<Side>('blue')
  const [nextFirstPickSide, setNextFirstPickSide] = useState<Side | null>(null)
  const [startedAt, setStartedAt] = useState(Date.now)
  const snapshot = useMemo<DraftSnapshot>(() => ({ gameNumber, pairIndex, draft, activeTurn, lockedHeroes, persistentBans, banHistory, previousRoundSummaries, matchups, matchScores, matchupHistory, roundWinner, firstPickSide, nextFirstPickSide, startedAt }), [gameNumber, pairIndex, draft, activeTurn, lockedHeroes, persistentBans, banHistory, previousRoundSummaries, matchups, matchScores, matchupHistory, roundWinner, firstPickSide, nextFirstPickSide, startedAt])
  const applySnapshot = useCallback((state: DraftSnapshot) => {
    setGameNumber(state.gameNumber)
    setPairIndex(state.pairIndex)
    setDraft(state.draft)
    setActiveTurn(state.activeTurn)
    setBanHistory(state.banHistory)
    setPreviousRoundSummaries(state.previousRoundSummaries)
    setMatchups(state.matchups)
    setMatchScores(state.matchScores)
    setMatchupHistory(state.matchupHistory)
    setRoundWinner(state.roundWinner)
    setFirstPickSide(state.firstPickSide)
    setNextFirstPickSide(state.nextFirstPickSide)
    setStartedAt(state.startedAt)
  }, [])
  const live = useLiveRoom(snapshot, applySnapshot)
  const preBanCount = PRE_BANS_PER_SIDE
  const turns = useMemo(() => createTurns(preBanCount, firstPickSide), [preBanCount, firstPickSide])
  const currentTurn = turns[activeTurn]
  const activeTurnIndexes = useMemo(() => {
    if (!currentTurn || currentTurn.phase !== 'pick') return currentTurn ? [activeTurn] : []
    const indexes = [activeTurn]
    const nextTurn = turns[activeTurn + 1]
    if (nextTurn?.phase === 'pick' && nextTurn.side === currentTurn.side) indexes.push(activeTurn + 1)
    return indexes
  }, [activeTurn, currentTurn, turns])
  const currentPairIndex = pairIndex
  const currentMatchup = matchups[currentPairIndex] ?? { blue: '', red: '' }
  const currentScore = matchScores[currentPairIndex] ?? { blue: 0, red: 0 }
  const usedNames = useMemo(() => [...draft.preBan.blue, ...draft.preBan.red, ...draft.picks.blue, ...draft.picks.red, draft.postBan.blue, draft.postBan.red].filter(Boolean).map((hero) => hero!.name), [draft])
  const unavailableNames = useMemo(() => new Set([...usedNames, ...persistentBans]), [usedNames, persistentBans])
  const filteredHeroes = useMemo(() => heroes
    .filter((hero) => hero.name.toLowerCase().includes(query.trim().toLowerCase()) && (!availableOnly || isAvailableHero(hero, currentTurn, draft, unavailableNames, gameNumber)) && (role === 'All' || hero.role === role) && (element === 'All' || hero.element === element))
    .sort((a, b) => elementOrder.indexOf(a.element) - elementOrder.indexOf(b.element) || a.name.localeCompare(b.name)), [heroes, query, role, element, availableOnly, currentTurn, draft, unavailableNames, gameNumber])

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${import.meta.env.BASE_URL}data/CeciliaBot.github.io-master/data/HeroDatabase.json`, { signal: controller.signal })
      .then((response) => { if (!response.ok) throw new Error('Roster unavailable'); return response.json() })
      .then((database: Record<string, { name: string; id: string; attribute: string; role: string }>) => {
        setHeroes(Object.values(database).map((hero) => ({ name: hero.name, short: hero.name.slice(0, 1), id: hero.id, role: roleNames[hero.role] ?? 'Warrior', element: elementNames[hero.attribute] ?? hero.attribute, tone: hero.attribute === 'wind' ? 'green' : hero.attribute })))
        setRosterStatus('ready')
      })
      .catch(() => { if (!controller.signal.aborted) setRosterStatus('fallback') })
    return () => controller.abort()
  }, [rosterAttempt])

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.isContentEditable || target?.closest('input, textarea, select') || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === '/') { event.preventDefault(); setMobileView('pool'); requestAnimationFrame(() => { searchInput.current?.focus(); searchInput.current?.select() }) }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])

  const resetDraft = () => { setDraft(createDraft(preBanCount)); setActiveTurn(0); setRoundWinner(null); setStartedAt(Date.now()) }
  const resetGame = () => {
    if (live.spectator) return
    if (!window.confirm('Reset current round and match score? All picks, bans, and the current pair score will be cleared.')) return
    resetDraft()
    setMatchScores((current) => current.map((score, index) => index === currentPairIndex ? { blue: 0, red: 0 } : score))
  }
  const startNextGame = () => {
    if (live.spectator) return
    if (gameNumber >= 15) return
    if (!roundWinner) return
    const nextHistory = [...banHistory, ...draft.preBan.blue, ...draft.preBan.red].filter((hero): hero is Hero => Boolean(hero)).slice(-10)
    const pairComplete = currentScore.blue >= 2 || currentScore.red >= 2
    if (pairComplete && currentPairIndex >= 4) return
    const selectedFirstPick = nextFirstPickSide ?? firstPickSide
    setPreviousRoundSummaries((current) => [...current, summarizeRound(draft, currentMatchup, gameNumber)])
    setBanHistory(nextHistory)
    setFirstPickSide(selectedFirstPick)
    setNextFirstPickSide(null)
    if (pairComplete) setMatchupHistory((current) => [...current, { matchup: matchups[currentPairIndex] ?? { blue: '', red: '' }, score: { ...currentScore } }])
    setGameNumber((current) => current + 1)
    if (pairComplete) setPairIndex((current) => current + 1)
    resetDraft()
  }

  const recordWin = (side: Side) => {
    if (live.spectator || currentTurn || roundWinner) return
    setRoundWinner(side)
    setNextFirstPickSide(null)
    setMatchScores((current) => current.map((score, index) => index === currentPairIndex ? { ...score, [side]: Math.min(2, score[side] + 1) } : score))
  }

  const chooseHero = (hero: Hero) => {
    if (live.spectator || !currentTurn) return
    const bannedTurnIndex = turns.findIndex((turn) => turn.phase === 'preban' && draft.preBan[turn.side][turn.index]?.name === hero.name)
    if (currentTurn.phase !== 'postban' && bannedTurnIndex >= 0) {
      setActiveTurn(bannedTurnIndex)
      setDraft((current) => {
        const turn = turns[bannedTurnIndex]
        const next: DraftState = { preBan: { blue: [...current.preBan.blue], red: [...current.preBan.red] }, picks: { blue: [...current.picks.blue], red: [...current.picks.red] }, postBan: { ...current.postBan } }
        next.preBan[turn.side][turn.index] = null
        return next
      })
      return
    }
    const pickedTurnIndex = turns.findIndex((turn) => turn.phase === 'pick' && draft.picks[turn.side][turn.index]?.name === hero.name)
    if (currentTurn.phase !== 'postban' && pickedTurnIndex >= 0) {
      setActiveTurn(pickedTurnIndex)
      setDraft((current) => {
        const turn = turns[pickedTurnIndex]
        const next: DraftState = { preBan: { blue: [...current.preBan.blue], red: [...current.preBan.red] }, picks: { blue: [...current.picks.blue], red: [...current.picks.red] }, postBan: { ...current.postBan } }
        next.picks[turn.side][turn.index] = null
        return next
      })
      return
    }
    const postBanTurnIndex = turns.findIndex((turn) => turn.phase === 'postban' && draft.postBan[turn.side]?.name === hero.name)
    if (currentTurn.phase === 'postban' && postBanTurnIndex >= 0) {
      setActiveTurn(postBanTurnIndex)
      const postBanSide = turns[postBanTurnIndex].side
      setDraft((current) => ({ ...current, postBan: { ...current.postBan, [postBanSide]: null } }))
      return
    }
    if (currentTurn.phase === 'postban') {
      if (!canPostBanHero(draft, currentTurn.side, hero.name, gameNumber)) return
    } else {
      const currentSlotHero = currentTurn.phase === 'preban' ? draft.preBan[currentTurn.side][currentTurn.index] : draft.picks[currentTurn.side][currentTurn.index]
      if (unavailableNames.has(hero.name) && currentSlotHero?.name !== hero.name) return
    }
    setDraft((current) => {
      const next: DraftState = { preBan: { blue: [...current.preBan.blue], red: [...current.preBan.red] }, picks: { blue: [...current.picks.blue], red: [...current.picks.red] }, postBan: { ...current.postBan } }
      if (currentTurn.phase === 'preban') next.preBan[currentTurn.side][currentTurn.index] = hero
      if (currentTurn.phase === 'pick') next.picks[currentTurn.side][currentTurn.index] = hero
      if (currentTurn.phase === 'postban') next.postBan[currentTurn.side] = hero
      return next
    })
    setActiveTurn((current) => {
      if (currentTurn.phase !== 'pick') return current + 1
      const previousTurn = turns[current - 1]
      const nextTurn = turns[current + 1]
      if (previousTurn?.phase === 'pick' && previousTurn.side === currentTurn.side && !draft.picks[currentTurn.side][previousTurn.index]) return current - 1
      if (nextTurn?.phase === 'pick' && nextTurn.side === currentTurn.side && !draft.picks[currentTurn.side][nextTurn.index]) return current + 1
      return current + 1
    })
  }

  const selectSlot = (turnIndex: number, slotHero?: Hero) => {
    if (live.spectator) return
    const turn = turns[turnIndex]
    if (!turn) return
    if (currentTurn?.phase === 'postban' && turn.phase === 'postban') {
      if (draft.postBan[turn.side]) setDraft((current) => ({ ...current, postBan: { ...current.postBan, [turn.side]: null } }))
      setActiveTurn(turnIndex)
      return
    }
    if (currentTurn?.phase === 'postban' && turn.phase === 'pick') {
      const targetHero = slotHero ?? draft.picks[turn.side][turn.index]
      if (!targetHero) return
      chooseHero(targetHero)
      return
    }
    if (turn.phase === 'postban' && draft.postBan[turn.side]) {
      setDraft((current) => ({ ...current, postBan: { ...current.postBan, [turn.side]: null } }))
      setActiveTurn(turnIndex)
      return
    }
    if (activeTurn === turnIndex && (turn.phase === 'preban' || turn.phase === 'pick')) {
      setDraft((current) => {
        const next: DraftState = { preBan: { blue: [...current.preBan.blue], red: [...current.preBan.red] }, picks: { blue: [...current.picks.blue], red: [...current.picks.red] }, postBan: { ...current.postBan } }
        if (turn.phase === 'preban' && current.preBan[turn.side][turn.index]) next.preBan[turn.side][turn.index] = null
        if (turn.phase === 'pick' && current.picks[turn.side][turn.index]) next.picks[turn.side][turn.index] = null
        return next
      })
      return
    }
    setActiveTurn(turnIndex)
  }

  const visibleRoundSummaries = roundWinner ? [...previousRoundSummaries, summarizeRound(draft, currentMatchup, gameNumber)] : previousRoundSummaries

  const pairComplete = currentScore.blue >= 2 || currentScore.red >= 2
  const tournamentComplete = Boolean(roundWinner && pairComplete && currentPairIndex === 4)
  const canAdvance = Boolean(roundWinner && (pairComplete || nextFirstPickSide) && !tournamentComplete && gameNumber < 15)
  const activePlayer = currentTurn ? currentMatchup[currentTurn.side] || (currentTurn.side === 'blue' ? 'Blue Side' : 'Red Side') : ''
  const phaseName = currentTurn?.phase === 'preban' ? 'Preban' : currentTurn?.phase === 'postban' ? 'Postban' : 'Pick'
  const availableCount = heroes.filter((hero) => isAvailableHero(hero, currentTurn, draft, unavailableNames, gameNumber)).length
  const filtersActive = Boolean(query || role !== 'All' || element !== 'All' || availableOnly)
  const clearFilters = () => { setQuery(''); setRole('All'); setElement('All'); setAvailableOnly(false) }

  return (
    <SpectatorContext value={live.spectator}><main className="app-shell">
      <header className="topbar">
        <a className="brand-lockup" href="#draft" aria-label="KWB Draft"><div className="brand-mark">K</div><div><strong>KWB <span>ARENA</span></strong><small>EPIC SEVEN DRAFT ROOM</small></div></a>
        <nav aria-label="Điều hướng"><a href="#draft">Bàn draft</a><a href="#history">Lịch sử <span>{visibleRoundSummaries.length}</span></a></nav>
        <span className="lunatic-badge">LUNATIC</span>
      </header>
      <section className="workspace-head">
        <div><div className="eyebrow">THE DRAFT IS YOURS</div><h1>Mỗi lựa chọn.<br className="mobile-break" /> Một <span>chiến thuật.</span></h1><p>5 cặp đấu · Best of three · Một hành trình Lunatic.</p></div>
        <div className="tournament-progress" aria-label="Tiến trình giải"><span>TIẾN TRÌNH GIẢI <b>ROUND {gameNumber} / 15</b></span><div>{Array.from({ length: 15 }, (_, index) => <i key={index} className={index + 1 === gameNumber ? 'current' : index + 1 < gameNumber ? 'done' : ''} title={`Round ${index + 1}`} />)}</div></div>
      </section>
      <LiveRoomPanel live={live} />
      <fieldset className="matchup-panel" id="matchup" disabled={live.spectator}>
        <legend className="sr-only">Thông tin cặp đấu</legend>
        <div className="matchup-meta"><span className="eyebrow">CẶP {currentPairIndex + 1} <span className="muted">/ 5</span></span><span className="best-of">BEST OF THREE</span>
          <div className="first-pick-control"><span>ĐI TRƯỚC</span>{(['blue', 'red'] as const).map((side) => <button key={side} type="button" aria-pressed={firstPickSide === side} className={firstPickSide === side ? 'selected' : ''} disabled={draft.picks.blue.some(Boolean) || draft.picks.red.some(Boolean)} onClick={() => setFirstPickSide(side)}>{side === 'blue' ? 'Blue' : 'Red'}</button>)}</div>
        </div>
        <div className="matchup-main">
          <label className="player-input blue"><span><i /> BLUE SIDE</span><input aria-label="Tên Blue Side" value={currentMatchup.blue} onChange={(event) => setMatchups((current) => current.map((matchup, index) => index === currentPairIndex ? { ...matchup, blue: event.target.value } : matchup))} placeholder="Player name" /></label>
          <div className="match-score"><b>{currentScore.blue} <span>:</span> {currentScore.red}</b><small>TỈ SỐ CẶP ĐẤU</small></div>
          <label className="player-input red"><span><i /> RED SIDE</span><input aria-label="Tên Red Side" value={currentMatchup.red} onChange={(event) => setMatchups((current) => current.map((matchup, index) => index === currentPairIndex ? { ...matchup, red: event.target.value } : matchup))} placeholder="Player name" /></label>
        </div>
        {!currentTurn && !roundWinner && <div className="round-result"><span>Draft đã hoàn tất. Đội nào thắng round này?</span><div className="winner-actions"><button type="button" onClick={() => recordWin('blue')}>{currentMatchup.blue || 'Blue Side'} thắng</button><button type="button" onClick={() => recordWin('red')}>{currentMatchup.red || 'Red Side'} thắng</button></div></div>}
        {roundWinner && <div className="round-result"><strong className="winner-announcement">✓ {currentMatchup[roundWinner] || (roundWinner === 'blue' ? 'Blue Side' : 'Red Side')} thắng round {gameNumber}</strong>{!pairComplete && gameNumber < 15 && <div className="next-first-pick"><span>Đội thua chọn lượt round sau:</span><button type="button" aria-pressed={nextFirstPickSide === (roundWinner === 'blue' ? 'red' : 'blue')} className={nextFirstPickSide === (roundWinner === 'blue' ? 'red' : 'blue') ? 'selected' : ''} onClick={() => setNextFirstPickSide(roundWinner === 'blue' ? 'red' : 'blue')}>Đi trước</button><button type="button" aria-pressed={nextFirstPickSide === roundWinner} className={nextFirstPickSide === roundWinner ? 'selected' : ''} onClick={() => setNextFirstPickSide(roundWinner)}>Đi sau</button></div>}{tournamentComplete && <span>Giải đấu đã hoàn tất.</span>}</div>}
        {matchupHistory.length > 0 && <div className="matchup-history">{matchupHistory.map(({ matchup, score }, index) => <MatchupResult key={`${matchup.blue}-${matchup.red}-${index}`} matchup={matchup} score={score} index={index} />)}</div>}
      </fieldset>
      <section className="draft-card" id="draft" aria-label="Bàn draft">
        <div className={`draft-head ${currentTurn?.phase ?? 'complete'} ${currentTurn?.side ?? ''}`}>
          <div className="turn-callout" role="status"><span className="phase-indicator">{currentTurn ? phaseName.toUpperCase() : 'HOÀN TẤT'}</span><div><strong>{currentTurn ? `${activePlayer} đang ${phaseName.toLowerCase()}` : tournamentComplete ? 'Giải đấu hoàn tất' : 'Sẵn sàng vào trận'}</strong><small>{live.spectator ? 'Bạn đang xem trực tiếp · Chỉ chủ phòng có thể thao tác' : currentTurn?.phase === 'postban' ? 'Chọn một hero của đối thủ để loại khỏi đội hình.' : currentTurn ? 'Chọn hero trong pool · Bấm vào slot để chỉnh sửa.' : roundWinner ? 'Kết quả đã được ghi nhận.' : 'Ghi nhận người thắng ở bảng tỉ số để tiếp tục.'}</small></div></div>
          <div className="draft-meta"><span className="turn-count">LƯỢT <b>{Math.min(activeTurn + 1, turns.length)}</b> / {turns.length}</span><RoundTimer startedAt={startedAt} /><button type="button" className="reset-button" onClick={resetGame} disabled={live.spectator} title="Xóa lựa chọn và tỉ số của cặp hiện tại">↺ Reset</button>{!currentTurn && !roundWinner && !live.spectator && <a className="result-link" href="#matchup">Ghi kết quả ↑</a>}{!tournamentComplete && gameNumber < 15 && Boolean(currentTurn || roundWinner) && <button type="button" className="advance-button" onClick={startNextGame} disabled={live.spectator || !canAdvance} title={!roundWinner ? 'Ghi nhận người thắng sau khi draft hoàn tất' : !pairComplete && !nextFirstPickSide ? 'Đội thua cần chọn lượt đi trước hoặc đi sau' : ''}>{pairComplete ? 'Cặp tiếp theo' : 'Round tiếp theo'} <span>→</span></button>}</div>
        </div>
        <div className="turn-track" aria-label="Thứ tự ban và pick">{turns.map((turn, index) => <div key={`${turn.phase}-${turn.side}-${turn.index}`} aria-current={index === activeTurn ? 'step' : undefined} title={`${turn.side === 'blue' ? 'Blue' : 'Red'} · ${turn.phase} ${turn.index + 1}`} className={`turn-step ${turn.side} ${turn.phase} ${index < activeTurn ? 'done' : ''} ${index === activeTurn ? 'current' : ''}`}><span>{turn.phase === 'preban' ? 'B' : turn.phase === 'pick' ? 'P' : 'PB'}{turn.index + 1}</span><i /></div>)}</div>
        <div className={`round-rules ${gameNumber === 15 ? 'no-protection' : ''}`}><span>◷ Cooldown: <b>{pickCooldownRounds(gameNumber)} round</b></span><span>{gameNumber === 15 ? '◇ Round 15: không protection' : '◇ Slot 3 được bảo vệ'}</span><details><summary>Luật round này</summary><p>Mỗi bên 2 preban và 5 pick. Hero pick ở round này nghỉ {pickCooldownRounds(gameNumber)} round, {pickAvailabilityRound(gameNumber) > 15 ? 'không mở lại trong giải.' : `được dùng lại từ round ${pickAvailabilityRound(gameNumber)}.`} {gameNumber === 15 ? 'Cả 5 slot đều có thể bị postban.' : 'Slot pick thứ 3 không thể bị postban.'}</p></details></div>
        <BanStrip draft={draft} banHistory={banHistory} activeTurn={currentTurn} onSlot={selectSlot} firstPickSide={firstPickSide} />
        <div className="mobile-view-tabs" role="group" aria-label="Hiển thị bàn draft"><button type="button" aria-pressed={mobileView === 'pool'} onClick={() => setMobileView('pool')}>Hero pool</button><button type="button" aria-pressed={mobileView === 'teams'} onClick={() => setMobileView('teams')}>Đội hình <span>{draft.picks.blue.filter(Boolean).length + draft.picks.red.filter(Boolean).length}/10</span></button></div>
        <div className={`arena-body view-${mobileView}`}>
          <DraftTeam name={currentMatchup.blue || 'BLUE SIDE'} accent="blue" slots={draft} side="blue" activeTurnIndexes={activeTurnIndexes} onSlot={selectSlot} firstPickSide={firstPickSide} gameNumber={gameNumber} />
          <section className="pool-section" aria-label="Hero pool">
            <div className="pool-head"><div><div className="eyebrow">XÂY DỰNG ĐỘI HÌNH</div><h2>Hero pool <span>{heroes.length}</span></h2></div><span className="pool-count"><b>{availableCount}</b> có thể chọn</span></div>
            <div className="controls"><div className="search-row"><label className="search-box"><span aria-hidden="true">⌕</span><input ref={searchInput} aria-label="Tìm hero" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setQuery('') }} placeholder="Tìm hero..." />{query ? <button type="button" onClick={() => { setQuery(''); searchInput.current?.focus() }} aria-label="Xóa tìm kiếm">×</button> : <kbd>/</kbd>}</label><label className={`availability-toggle ${availableOnly ? 'active' : ''}`}><input type="checkbox" checked={availableOnly} onChange={(event) => setAvailableOnly(event.target.checked)} /><span>Có thể chọn</span></label></div>
              <div className="filter-groups"><FilterGroup label="Nguyên tố"><div className="filter-options">{elements.map((item) => <button type="button" key={item} aria-pressed={element === item} className={`filter-option ${element === item ? 'active' : ''}`} aria-label={item === 'All' ? 'All elements' : item} title={item === 'All' ? 'Tất cả nguyên tố' : item} onClick={() => setElement((current) => current === item ? 'All' : item)}>{item === 'All' ? 'Tất cả' : <Icon src={elementIcons[item]} label={item} />}</button>)}</div></FilterGroup><FilterGroup label="Class"><div className="filter-options">{roles.map((item) => <button type="button" key={item} aria-pressed={role === item} className={`filter-option ${role === item ? 'active' : ''}`} aria-label={item === 'All' ? 'All classes' : item} title={item === 'All' ? 'Tất cả class' : item} onClick={() => setRole((current) => current === item ? 'All' : item)}>{item === 'All' ? 'Tất cả' : <Icon src={roleIcons[item]} label={item} />}</button>)}</div></FilterGroup></div>
            </div>
            <div className="pool-toolbar"><span aria-live="polite">Hiển thị <b>{filteredHeroes.length}</b> hero{rosterStatus === 'loading' ? ' · Đang tải roster…' : ''}</span>{filtersActive ? <button type="button" onClick={clearFilters}>Xóa bộ lọc ×</button> : <div className="pool-legend"><span className="legend-pick">● Pick</span><span className="legend-ban">● Ban</span><span className="legend-cd">● CD</span></div>}</div>
            {rosterStatus === 'fallback' && <div className="roster-notice" role="status">Chưa tải được roster đầy đủ.<button type="button" onClick={() => { setRosterStatus('loading'); setRosterAttempt((value) => value + 1) }}>Thử lại</button></div>}
            <div className="hero-grid">{filteredHeroes.map((hero) => <HeroCard key={hero.name} hero={hero} currentTurn={currentTurn} draft={draft} unavailableNames={unavailableNames} onChoose={chooseHero} gameNumber={gameNumber} cooldown={cooldownByName.get(hero.name)} />)}</div>
            {filteredHeroes.length === 0 && <div className="empty-roster"><span aria-hidden="true">⌕</span><h3>{currentTurn ? 'Không tìm thấy hero phù hợp' : 'Draft đã hoàn tất'}</h3><p>{currentTurn ? 'Thử tên khác hoặc bỏ bớt bộ lọc.' : 'Ghi nhận người thắng ở bảng tỉ số để tiếp tục.'}</p><button type="button" onClick={clearFilters}>{currentTurn ? 'Xóa tất cả bộ lọc' : 'Xem tất cả hero'}</button></div>}
          </section>
          <DraftTeam name={currentMatchup.red || 'RED SIDE'} accent="red" slots={draft} side="red" activeTurnIndexes={activeTurnIndexes} onSlot={selectSlot} firstPickSide={firstPickSide} gameNumber={gameNumber} />
        </div>
      </section>
      <section className="history-section" id="history"><div className="section-heading"><div><div className="eyebrow">NHÌN LẠI TỪNG LỰA CHỌN</div><h2>Lịch sử round <span>{visibleRoundSummaries.length}</span></h2></div><a href="#draft">Về bàn draft ↑</a></div>{visibleRoundSummaries.length > 0 ? <div className="previous-round-history">{visibleRoundSummaries.map((summary, index) => <PreviousRoundSummary key={`${summary.round}-${summary.matchup.blue}-${summary.matchup.red}`} summary={summary} initialExpanded={index === visibleRoundSummaries.length - 1} />)}</div> : <div className="history-empty"><span>◷</span><p>Lịch sử sẽ xuất hiện sau khi bạn ghi nhận kết quả round đầu tiên.</p></div>}</section>
      <footer><span>KWB ARENA <i>/</i> EPIC SEVEN LUNATIC</span><span>5 CẶP ĐẤU <i>·</i> BEST OF THREE</span></footer>
    </main></SpectatorContext>
  )
}

function isAvailableHero(hero: Hero, turn: Turn | undefined, draft: DraftState, unavailableNames: Set<string>, round: number) {
  return Boolean(turn && (turn.phase === 'postban' ? canPostBanHero(draft, turn.side, hero.name, round) : !unavailableNames.has(hero.name)))
}

function MatchupResult({ matchup, score, index }: { matchup: Matchup; score: MatchScore; index: number }) {
  const blueName = matchup.blue || 'Blue'
  const redName = matchup.red || 'Red'
  return <span className="matchup-result">PAIR {index + 1}: {score.blue > score.red ? <strong className="pair-winner">{blueName}</strong> : blueName} vs {score.red > score.blue ? <strong className="pair-winner">{redName}</strong> : redName} / {score.blue} - {score.red}</span>
}

function PreviousRoundSummary({ summary, initialExpanded }: { summary: RoundSummary; initialExpanded: boolean }) {
  const [expanded, setExpanded] = useState(initialExpanded)
  const banHalf = Math.ceil(summary.preBans.length / 2)
  return <details className="previous-round-picks" data-round={summary.round} open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary className="previous-round-heading"><div><div className="eyebrow">ROUND {summary.round}</div><strong>{summary.matchup.blue || 'Blue'} vs {summary.matchup.red || 'Red'}</strong></div><span className="previous-round-round">{summary.round === 15 ? 'KHÔNG PROTECTION' : 'SLOT 3 PROTECTED'}</span></summary>
    <div className="history-teams">{(['blue', 'red'] as const).map((side) => {
      const picks = summary.picks.filter((pick) => pick.side === side)
      const preBans = side === 'blue' ? summary.preBans.slice(0, banHalf) : summary.preBans.slice(banHalf)
      const removedHero = summary.postBans.find((ban) => ban.side !== side)?.hero
      return <div className={`history-team ${side}`} key={side}>
        <h3>{summary.matchup[side] || (side === 'blue' ? 'Blue Side' : 'Red Side')}</h3>
        <div className="history-group history-picks"><h4>PICK <span>Hero đã chọn</span></h4><div className="history-heroes">{picks.map(({ hero, protected: protectedSlot }) => <HistoryHero key={hero.name} hero={hero} protectedSlot={protectedSlot} banned={removedHero?.name === hero.name} />)}</div></div>
        <div className="history-group history-prebans"><h4>PREBAN <span>Hero cấm trước</span></h4><div className="history-heroes">{preBans.map((hero) => <HistoryHero key={hero.name} hero={hero} banned />)}</div></div>
      </div>
    })}</div>
  </details>
}

function HistoryHero({ hero, banned = false, protectedSlot = false }: { hero: Hero; banned?: boolean; protectedSlot?: boolean }) {
  return <div className="history-hero" data-hero={hero.name}>
    <div className={`round-hero ${banned ? 'round-hero-banned' : ''} ${protectedSlot ? 'round-hero-protected' : ''}`} title={hero.name}><HeroPortrait hero={hero} />{banned && <span className="round-ban-mark">×</span>}{protectedSlot && <Icon src="_cm_safeguard_glow.png" label="Protected pick" />}</div>
    <strong>{hero.name}</strong>
  </div>
}

function HeroCard({ hero, currentTurn, draft, unavailableNames, onChoose, gameNumber, cooldown }: { hero: Hero; currentTurn?: Turn; draft: DraftState; unavailableNames: Set<string>; onChoose: (hero: Hero) => void; gameNumber: number; cooldown?: HeroCooldown }) {
  const spectator = useContext(SpectatorContext)
  const opponent = currentTurn?.side === 'blue' ? 'red' : 'blue'
  const postBanTarget = currentTurn?.phase === 'postban' && canPostBanHero(draft, currentTurn.side, hero.name, gameNumber)
  const protectedHero = currentTurn?.phase === 'postban' && isProtectedPick(gameNumber, 2) && draft.picks[opponent][2]?.name === hero.name
  const bannedHero = [...draft.preBan.blue, ...draft.preBan.red].some((ban) => ban?.name === hero.name)
  const pickedHero = [...draft.picks.blue, ...draft.picks.red].some((pick) => pick?.name === hero.name)
  const postBanHero = draft.postBan.blue?.name === hero.name || draft.postBan.red?.name === hero.name
  const disabled = currentTurn?.phase === 'postban' ? (!postBanHero && (!postBanTarget || protectedHero)) : bannedHero || pickedHero ? false : unavailableNames.has(hero.name)
  const selectableHero = currentTurn?.phase === 'postban' ? Boolean(postBanTarget && !protectedHero) : !disabled && !bannedHero && !pickedHero && !postBanHero
  return <button type="button" disabled={spectator || !currentTurn || disabled} title={cooldown ? `${hero.name} · Đã dùng round ${cooldown.usedRound} · Dùng lại round ${cooldown.availableRound}` : hero.name} className={`hero-tile ${cooldown ? 'cooling-down' : ''} ${selectableHero ? 'pickable' : ''} ${bannedHero ? 'banned' : ''} ${postBanHero ? 'postbanned' : ''} ${disabled && currentTurn?.phase !== 'postban' ? 'chosen' : ''} ${pickedHero || postBanHero ? 'selected' : ''} ${protectedHero ? 'protected' : ''}`} onClick={() => onChoose(hero)}><HeroPortrait hero={hero} /><span className="hero-info"><b>{hero.name}</b><small>{roleIcons[hero.role] && <Icon src={roleIcons[hero.role]} label={hero.role} />} {elementIcons[hero.element] && <Icon src={elementIcons[hero.element]} label={hero.element} />}</small>{cooldown && <span className="hero-cooldown-note">Đã dùng R{cooldown.usedRound}<br />Dùng lại R{cooldown.availableRound}</span>}</span>{protectedHero ? <em>◇ Bảo vệ</em> : cooldown ? <em>CD</em> : bannedHero || postBanHero || (unavailableNames.has(hero.name) && !pickedHero) ? <em>Ban</em> : pickedHero ? <em>Pick</em> : null}</button>
}

function BanStrip({ draft, banHistory, activeTurn, onSlot, firstPickSide }: { draft: DraftState; banHistory: Hero[]; activeTurn?: Turn; onSlot: (turnIndex: number) => void; firstPickSide: Side }) {
  const turns = createTurns(draft.preBan.blue.length, firstPickSide)
  return <div className="ban-strip"><div className="ban-strip-title"><span>PREBAN</span><small>2 hero mỗi bên</small>{banHistory.length > 0 && <details className="ban-history"><summary>{banHistory.length} preban trước <span>⌄</span></summary><div>{banHistory.map((hero, index) => <div className="past-ban" key={`${hero.name}-${index}`}><HeroPortrait hero={hero} /><span>{hero.name}</span></div>)}</div></details>}</div>
    <div className="ban-sides">{(['blue', 'red'] as const).map((side) => <div className={`ban-side ${side}`} key={side}><span>{side === 'blue' ? 'BLUE' : 'RED'}</span><div className="ban-slots">{draft.preBan[side].map((hero, index) => { const turnIndex = turns.findIndex((turn) => turn.phase === 'preban' && turn.side === side && turn.index === index); return <Slot key={`${side}-${index}`} type="ban" hero={hero} slotNumber={index + 1} active={activeTurn?.phase === 'preban' && activeTurn.side === side && activeTurn.index === index} onSlot={() => onSlot(turnIndex)} /> })}</div></div>)}</div>
  </div>
}

function DraftTeam({ name, accent, slots, side, activeTurnIndexes, onSlot, firstPickSide, gameNumber }: { name: string; accent: Side; slots: DraftState; side: Side; activeTurnIndexes: number[]; onSlot: (turnIndex: number, hero?: Hero) => void; firstPickSide: Side; gameNumber: number }) {
  const turns = createTurns(slots.preBan[side].length, firstPickSide)
  const findTurn = (phase: Phase, index: number) => turns.findIndex((turn) => turn.phase === phase && turn.side === side && turn.index === index)
  const removedHero = slots.postBan[side === 'blue' ? 'red' : 'blue']
  const active = activeTurnIndexes.some((index) => turns[index]?.side === side)
  return <div className={`team-panel ${accent} ${active ? 'active-team' : ''}`}><div className="team-title"><span className="team-badge">{accent === 'blue' ? '◆' : '◇'}</span><div><small>{accent.toUpperCase()} SIDE · {firstPickSide === accent ? 'ĐI TRƯỚC' : 'ĐI SAU'}</small><b>{name}</b></div><span className="team-count">{slots.picks[side].filter(Boolean).length}<small>/5</small></span></div><div className="slot-group picks"><div className="slots picks-five">{slots.picks[side].map((hero, index) => { const turnIndex = findTurn('pick', index); return <Slot key={`pick-${index}`} type="pick" hero={hero} banned={Boolean(hero && removedHero?.name === hero.name)} slotNumber={index + 1} protectedSlot={isProtectedPick(gameNumber, index)} active={activeTurnIndexes.includes(turnIndex)} onSlot={() => onSlot(turnIndex, hero ?? undefined)} /> })}</div></div><div className="postban-line"><span>POSTBAN</span><Slot type="postban" hero={slots.postBan[side]} active={activeTurnIndexes.includes(findTurn('postban', 0))} onSlot={() => onSlot(findTurn('postban', 0))} /></div></div>
}

function Slot({ type, hero, active, protectedSlot, onSlot, slotNumber, banned = false }: { type: 'ban' | 'pick' | 'postban'; hero: Hero | null; active: boolean; protectedSlot?: boolean; onSlot: () => void; slotNumber?: number; banned?: boolean }) {
  const spectator = useContext(SpectatorContext)
  return <button type="button" disabled={spectator} aria-label={`${type}: ${hero?.name ?? 'Empty slot'}${banned ? ' · Bị ban' : ''}`} title={hero ? `${hero.name}${banned ? ' · Bị postban' : protectedSlot ? ' · Được bảo vệ' : ' · Bấm để chỉnh sửa'}` : undefined} className={`draft-slot ${type} ${active ? 'active' : ''} ${hero ? 'filled' : ''} ${protectedSlot ? 'protection' : ''} ${banned ? 'banned-slot' : ''}`} onClick={onSlot}>
    {slotNumber && <span className="slot-index">{String(slotNumber).padStart(2, '0')}</span>}
    {hero ? <><HeroPortrait hero={hero} variant={type === 'pick' ? 'l' : 's'} /><span className="slot-copy"><b>{hero.name}</b>{type === 'pick' && <span className="slot-meta"><Icon src={elementIcons[hero.element]} label={hero.element} /><Icon src={roleIcons[hero.role]} label={hero.role} /></span>}</span>{protectedSlot && <Icon src="_cm_safeguard_glow.png" label="Protected slot" />}{banned && <span className="ban-stamp">BANNED</span>}</> : <><strong>{protectedSlot ? <Icon src="_cm_safeguard_glow.png" label="Protected slot" /> : type === 'ban' || type === 'postban' ? '×' : '+'}</strong><small>{active ? 'ĐANG CHỌN' : protectedSlot ? 'PROTECTION' : type === 'postban' ? 'Chọn hero đối thủ' : type === 'ban' ? 'Chưa preban' : 'Chưa chọn hero'}</small></>}
  </button>
}

function Icon({ src, label, className = '' }: { src: string; label: string; className?: string }) {
  return <img className={`metadata-icon ${className}`} src={assetPath(src)} alt={label} title={label} />
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="filter-group"><span className="filter-group-label">{label}</span><div className="filter-group-line" /><span className="filter-group-spark">✦</span>{children}</div>
}

function HeroPortrait({ hero, variant = 's' }: { hero: Hero; variant?: 's' | 'l' }) {
  const imagePath = hero.id ? `${import.meta.env.BASE_URL}E7Assets-Temp-main/assets/face/${hero.id}_${variant}.png` : undefined
  const handleImageError = (event: React.SyntheticEvent<HTMLImageElement>) => {
    if (hero.id && variant === 'l' && event.currentTarget.dataset.fallback !== 'true') {
      event.currentTarget.dataset.fallback = 'true'
      event.currentTarget.src = `${import.meta.env.BASE_URL}E7Assets-Temp-main/assets/face/${hero.id}_s.png`
      return
    }
    event.currentTarget.style.display = 'none'
    event.currentTarget.parentElement?.classList.add('fallback')
  }
  return <span className={`hero-portrait ${hero.tone} ${imagePath ? '' : 'fallback'}`}>{imagePath && <img src={imagePath} alt="" loading={variant === 'l' ? 'eager' : 'lazy'} decoding="async" onError={handleImageError} />}<b>{hero.short}</b></span>
}

export default App
