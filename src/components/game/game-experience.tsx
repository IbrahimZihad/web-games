"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Bookmark, Building2, CalendarDays, Check, ChevronRight, Expand, Gamepad2,
  Heart, LoaderCircle, Maximize, MessageCircle, Minimize, Monitor, Play,
  RotateCcw, Share2, Smartphone, Star, ThumbsDown, ThumbsUp, Trophy,
  UserCheck, UserPlus, X,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useApp } from "@/components/providers";
import { useGamePresence } from "@/components/realtime-provider";
import { GameGrid } from "@/components/game-row";
import { gameFragment, graphqlRequest } from "@/lib/client-graphql";
import { cn, formatCompact, formatDate } from "@/lib/format";
import type { CommentDTO, GameDTO, LeaderboardEntryDTO, VoteType } from "@/lib/types";

const ratioClasses: Record<GameDTO["aspectRatio"], string> = {
  RATIO_16_9: "aspect-video",
  RATIO_4_3: "aspect-[4/3]",
  RATIO_9_16: "aspect-[9/16] max-w-[430px]",
  RESPONSIVE: "h-[min(72vh,760px)]",
};

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenViewport = HTMLDivElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

function currentFullscreenElement() {
  const fullscreenDocument = document as FullscreenDocument;
  return document.fullscreenElement ?? fullscreenDocument.webkitFullscreenElement ?? null;
}

export function GameExperience({ game }: { game: GameDTO }) {
  const { user, isFavorite, toggleFavorite, recordHistory, openAuth, notify } = useApp();
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [theater, setTheater] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenFallback, setFullscreenFallback] = useState(false);
  const [frameKey, setFrameKey] = useState(0);
  const [playCount, setPlayCount] = useState(game.playCount);
  const [votes, setVotes] = useState({ likes: game.likesCount, dislikes: game.dislikesCount });
  const [vote, setVote] = useState<VoteType | null>(null);
  const [comments, setComments] = useState<CommentDTO[]>(game.comments);
  const [commentBody, setCommentBody] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [score, setScore] = useState<number | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntryDTO[]>([]);
  const [recommendations, setRecommendations] = useState<GameDTO[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<number>>(() => new Set());
  const [followPending, setFollowPending] = useState<number | null>(null);
  const livePlayers = useGamePresence(game.id, playing);
  const viewportRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const scoreChainRef = useRef<Promise<void>>(Promise.resolve());
  const lastSubmittedScoreRef = useRef(-1);
  const lastScoreSubmitAtRef = useRef(0);
  const scoreErrorNotifiedRef = useRef(false);
  const saved = isFavorite(game.id);
  const immersive = fullscreen || fullscreenFallback;

  const sendFullscreenState = useCallback((active: boolean) => {
    iframeRef.current?.contentWindow?.postMessage({ type: "NEXUS_FULLSCREEN", active }, "*");
  }, []);

  useEffect(() => {
    const onFullscreen = () => setFullscreen(Boolean(currentFullscreenElement()));
    document.addEventListener("fullscreenchange", onFullscreen);
    document.addEventListener("webkitfullscreenchange", onFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreen);
      document.removeEventListener("webkitfullscreenchange", onFullscreen);
    };
  }, []);

  useEffect(() => {
    sendFullscreenState(immersive);
  }, [immersive, frameKey, sendFullscreenState]);

  useEffect(() => {
    if (!fullscreenFallback) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullscreenFallback(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [fullscreenFallback]);

  useEffect(() => {
    if (!theater) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setTheater(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", onKeyDown); };
  }, [theater]);

  const refreshLeaderboard = useCallback(async () => {
    try {
      const data = await graphqlRequest<{ leaderboard: LeaderboardEntryDTO[] }>(
        `query GameLeaderboard($gameId: ID!) { leaderboard(gameId: $gameId, limit: 5) { rank score user { id username avatarUrl role } } }`,
        { gameId: String(game.id) },
      );
      setLeaderboard(data.leaderboard);
    } catch {
      setLeaderboard([]);
    }
  }, [game.id]);

  const loadSocialGraph = useCallback(async () => {
    if (!user) {
      setFollowingIds(new Set());
      setRecommendations([]);
      return;
    }
    try {
      const data = await graphqlRequest<{ myFollowing: { id: string }[]; networkRecommendations: GameDTO[] }>(
        `query PlayerNetwork($limit: Int) {
          myFollowing { id username avatarUrl role }
          networkRecommendations(limit: $limit) { ...GameFields }
        }
        ${gameFragment}`,
        { limit: 6 },
      );
      setFollowingIds(new Set(data.myFollowing.map((player) => Number(player.id))));
      setRecommendations(data.networkRecommendations.map((item) => ({
        ...item,
        id: Number(item.id),
        category: { ...item.category, id: Number(item.category.id) },
        tags: item.tags.map((tag) => ({ ...tag, id: Number(tag.id) })),
      })));
    } catch {
      setRecommendations([]);
    }
  }, [user]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => { void refreshLeaderboard(); });
    return () => window.cancelAnimationFrame(frame);
  }, [refreshLeaderboard]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => { void loadSocialGraph(); });
    return () => window.cancelAnimationFrame(frame);
  }, [loadSocialGraph]);

  const submitScore = useCallback((value: number, force = false) => {
    if (!user) return;
    const nextScore = Math.floor(value);
    if (!Number.isSafeInteger(nextScore) || nextScore < 0 || nextScore > 999_999_999 || nextScore <= lastSubmittedScoreRef.current) return;
    const now = Date.now();
    if (!force && now - lastScoreSubmitAtRef.current < 3_000) return;
    lastScoreSubmitAtRef.current = now;
    scoreChainRef.current = scoreChainRef.current.then(async () => {
      if (nextScore <= lastSubmittedScoreRef.current) return;
      try {
        const data = await graphqlRequest<{ submitScore: { score: number } }>(
          `mutation SaveRunScore($gameId: ID!, $score: Int!) { submitScore(gameId: $gameId, score: $score) { gameId userId score updatedAt } }`,
          { gameId: String(game.id), score: nextScore },
        );
        lastSubmittedScoreRef.current = data.submitScore.score;
        scoreErrorNotifiedRef.current = false;
        void refreshLeaderboard();
      } catch (error) {
        if (!scoreErrorNotifiedRef.current) {
          scoreErrorNotifiedRef.current = true;
          notify(error instanceof Error ? error.message : "Your score could not be saved.", "error");
        }
      }
    });
  }, [game.id, notify, refreshLeaderboard, user]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (event.data?.type === "GAME_SCORE" && Number.isFinite(event.data.score)) {
        const nextScore = Math.max(0, Math.floor(Number(event.data.score)));
        setScore(nextScore);
        submitScore(nextScore, event.data.final === true);
      }
      if (event.data?.type === "NEXUS_READY") {
        setLoading(false);
        iframeRef.current?.contentWindow?.postMessage({ type: "NEXUS_PLAY" }, "*");
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [submitScore]);

  async function startGame() {
    setPlaying(true);
    setLoading(true);
    setPlayCount((count) => count + 1);
    try {
      await recordHistory(game.id);
    } catch {
      notify("The game is ready, but play history could not be saved.", "error");
    }
  }

  async function handleVote(nextVote: VoteType) {
    if (!user) {
      notify("Sign in to rate this game.", "info");
      openAuth("login");
      return;
    }
    try {
      const data = await graphqlRequest<{ voteGame: GameDTO }>(
        "mutation VoteGame($gameId: ID!, $vote: VoteType!) { voteGame(gameId: $gameId, vote: $vote) { id likesCount dislikesCount } }",
        { gameId: String(game.id), vote: nextVote },
      );
      setVotes({ likes: data.voteGame.likesCount, dislikes: data.voteGame.dislikesCount });
      setVote((current) => current === nextVote ? null : nextVote);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Your vote could not be saved.", "error");
    }
  }

  async function save() {
    try { await toggleFavorite(game.id); } catch { notify("The favorite could not be updated.", "error"); }
  }

  async function toggleFullscreen() {
    const viewport = viewportRef.current;
    if (!viewport) return;

    if (fullscreenFallback) {
      setFullscreenFallback(false);
      return;
    }

    if (currentFullscreenElement()) {
      const fullscreenDocument = document as FullscreenDocument;
      try {
        if (fullscreenDocument.exitFullscreen) await fullscreenDocument.exitFullscreen();
        else await fullscreenDocument.webkitExitFullscreen?.();
      } catch {
        notify("Fullscreen could not be closed. Press Escape to exit.", "error");
      }
      return;
    }

    setTheater(false);
    const fullscreenViewport = viewport as FullscreenViewport;
    const requestFullscreen = fullscreenViewport.requestFullscreen ?? fullscreenViewport.webkitRequestFullscreen;
    if (requestFullscreen) {
      try {
        await requestFullscreen.call(viewport);
        return;
      } catch {
        setFullscreenFallback(true);
        return;
      }
    }

    setFullscreenFallback(true);
  }

  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      notify("Game link copied to clipboard.", "success");
    } catch {
      notify("Copy the page URL to share this game.", "info");
    }
  }

  async function toggleFollow(playerId: number) {
    if (!user) {
      openAuth("login");
      return;
    }
    if (playerId === user.id || followPending !== null) return;
    setFollowPending(playerId);
    const following = followingIds.has(playerId);
    try {
      await graphqlRequest<{ followUser: boolean; unfollowUser: boolean }>(
        following
          ? `mutation UnfollowPlayer($userId: ID!) { unfollowUser(userId: $userId) }`
          : `mutation FollowPlayer($userId: ID!) { followUser(userId: $userId) }`,
        { userId: String(playerId) },
      );
      setFollowingIds((current) => {
        const next = new Set(current);
        if (following) next.delete(playerId);
        else next.add(playerId);
        return next;
      });
      await loadSocialGraph();
      notify(following ? "Player unfollowed." : "Player followed.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "The follow could not be updated.", "error");
    } finally {
      setFollowPending(null);
    }
  }

  async function postComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) { openAuth("login"); return; }
    const body = commentBody.trim();
    if (!body) return;
    setSubmittingComment(true);
    try {
      const data = await graphqlRequest<{ addComment: CommentDTO }>(
        `mutation AddComment($gameId: ID!, $body: String!) { addComment(gameId: $gameId, body: $body) { id body createdAt user { id username avatarUrl role } } }`,
        { gameId: String(game.id), body },
      );
      setComments((current) => [data.addComment, ...current]);
      setCommentBody("");
      notify("Comment posted.", "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Your comment could not be posted.", "error");
    } finally {
      setSubmittingComment(false);
    }
  }

  const positive = votes.likes + votes.dislikes > 0 ? Math.round((votes.likes / (votes.likes + votes.dislikes)) * 100) : 0;

  return (
    <div className="mx-auto max-w-[1500px]">
      <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-2 text-xs text-app-muted-text">
        <Link href="/" className="hover:text-app-text">Home</Link><ChevronRight size={12} />
        <Link href={`/category/${game.category.slug}`} className="hover:text-app-text">{game.category.name}</Link><ChevronRight size={12} />
        <span className="truncate text-app-secondary">{game.title}</span>
      </nav>

      <div className={cn("game-player-container on-dark", theater && "fixed inset-0 z-[80] flex flex-col bg-black p-0 sm:p-4")}>
        {theater && !playing && <div className="mb-3 flex items-center justify-between px-1 text-sm text-zinc-400"><span className="font-semibold text-white">{game.title}</span><button onClick={() => setTheater(false)} className="icon-button" aria-label="Exit theater mode"><X size={18} /></button></div>}
        <div
          ref={viewportRef}
          data-fullscreen={immersive ? "true" : "false"}
          className={cn(
            "game-viewport relative mx-auto w-full overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl shadow-black/40 sm:rounded-2xl",
            theater ? "max-w-none flex-1" : ratioClasses[game.aspectRatio],
            fullscreenFallback && "nexus-fullscreen-fallback",
          )}
        >
          {!playing ? (
            <>
              <Image src={game.thumbnailUrl} alt={`${game.title} game cover`} fill priority sizes="(max-width: 768px) 100vw, 80vw" className="object-cover" />
              <div className="absolute inset-0 bg-black/45 backdrop-blur-[2px]" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20" />
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center">
                <span className="mb-4 rounded-full border border-white/15 bg-black/30 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-white/80 backdrop-blur-md">Instant play · no download</span>
                <h1 className="max-w-2xl text-3xl font-black tracking-[-0.04em] text-white sm:text-5xl">{game.title}</h1>
                <p className="mt-3 hidden max-w-lg text-sm text-zinc-300 sm:block">{game.tagline}</p>
                <button onClick={startGame} className="primary-button mt-6 h-13 px-7 text-sm sm:h-14 sm:px-8"><Play size={19} fill="currentColor" />Play now</button>
                <p className="mt-3 text-[11px] text-white/50">The game loads only when you press play.</p>
              </div>
            </>
          ) : (
            <>
              <iframe
                key={frameKey}
                ref={iframeRef}
                src={game.embedUrl}
                title={`${game.title} game`}
                className="h-full w-full border-0 bg-black"
                sandbox="allow-scripts allow-pointer-lock allow-forms"
                allow="autoplay; fullscreen; gamepad"
                onLoad={() => {
                  setLoading(false);
                  sendFullscreenState(immersive);
                  iframeRef.current?.contentWindow?.postMessage({ type: "NEXUS_PLAY" }, "*");
                }}
              />
              {loading && <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-[#0b0c12] text-zinc-400"><LoaderCircle size={30} className="animate-spin text-violet-400" /><p className="mt-4 text-sm font-semibold">Loading {game.title}…</p><p className="mt-1 text-xs text-zinc-600">Preparing your game</p></div>}
              {score !== null && <div className="pointer-events-none absolute right-3 top-3 rounded-lg border border-white/15 bg-black/65 px-3 py-2 text-xs font-bold text-white backdrop-blur-md"><span className="mr-2 text-zinc-500">SCORE</span>{score.toLocaleString()}</div>}
              {immersive && <button type="button" onClick={toggleFullscreen} className="game-fullscreen-exit absolute z-20 grid size-11 place-items-center rounded-xl border border-white/20 bg-black/65 text-white shadow-lg backdrop-blur-md transition hover:bg-black/85" aria-label="Exit fullscreen" title="Exit fullscreen"><X size={21} /></button>}
            </>
          )}
          {!immersive && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center gap-2 bg-gradient-to-b from-black/75 via-black/25 to-transparent px-3 py-3 sm:px-4" role="toolbar" aria-label="Game controls">
              <div className="mr-auto hidden min-w-0 items-center gap-3 lg:flex">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-violet-500/15 text-violet-300"><Gamepad2 size={18} /></span>
                <div className="min-w-0"><p className="truncate text-sm font-bold text-white">{game.title}</p><p className="mt-0.5 text-[11px] text-zinc-400">{formatCompact(playCount)} plays{livePlayers !== null ? ` · ${formatCompact(livePlayers)} playing now` : ""}</p></div>
              </div>
              {playing && livePlayers !== null && <span className="mr-auto inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/15 bg-black/55 px-2.5 py-2 text-[11px] font-bold text-emerald-300 backdrop-blur-md sm:hidden"><span className="size-1.5 rounded-full bg-emerald-400" />{formatCompact(livePlayers)} live</span>}
              <div className="pointer-events-auto hidden items-center rounded-lg border border-white/[0.06] bg-black/35 p-0.5 sm:flex">
                <button onClick={() => handleVote("LIKE")} aria-label="Like game" className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold transition", vote === "LIKE" ? "bg-emerald-500/15 text-emerald-300" : "text-zinc-300 hover:bg-white/5 hover:text-emerald-300")}><ThumbsUp size={15} />{formatCompact(votes.likes)}</button>
                <span className="h-4 w-px bg-white/[0.07]" />
                <button onClick={() => handleVote("DISLIKE")} aria-label="Dislike game" className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold transition", vote === "DISLIKE" ? "bg-rose-500/15 text-rose-300" : "text-zinc-300 hover:bg-white/5 hover:text-rose-300")}><ThumbsDown size={15} />{formatCompact(votes.dislikes)}</button>
              </div>
              <span className="pointer-events-auto hidden sm:inline-flex"><button onClick={save} className={cn("icon-button bg-black/55 text-white backdrop-blur-md hover:bg-black/80", saved && "border-violet-400/25 bg-violet-500/15 text-violet-300")} aria-label={saved ? "Remove from favorites" : "Add to favorites"} title={saved ? "Remove from favorites" : "Add to favorites"}>{saved ? <Check size={17} /> : <Bookmark size={17} />}</button></span>
              {playing && <button onClick={() => { setFrameKey((key) => key + 1); setLoading(true); setScore(null); }} className="icon-button pointer-events-auto bg-black/55 text-white backdrop-blur-md hover:bg-black/80" aria-label="Restart game" title="Restart game"><RotateCcw size={16} /></button>}
              <span className="pointer-events-auto hidden sm:inline-flex"><button onClick={() => setTheater((value) => !value)} className={cn("icon-button bg-black/55 text-white backdrop-blur-md hover:bg-black/80", theater && "border-violet-400/25 bg-violet-500/15 text-violet-300")} aria-label={theater ? "Exit theater mode" : "Theater mode"} title={theater ? "Exit theater mode" : "Theater mode"}>{theater ? <Minimize size={16} /> : <Expand size={16} />}</button></span>
              <button onClick={toggleFullscreen} className="icon-button pointer-events-auto bg-black/55 text-white backdrop-blur-md hover:bg-black/80" aria-label={immersive ? "Exit fullscreen" : "Enter fullscreen"} title={immersive ? "Exit fullscreen" : "Fullscreen"}>{immersive ? <Minimize size={17} /> : <Maximize size={17} />}</button>
              <span className="pointer-events-auto hidden md:inline-flex"><button onClick={share} className="icon-button bg-black/55 text-white backdrop-blur-md hover:bg-black/80" aria-label="Share game" title="Share game"><Share2 size={16} /></button></span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-9 grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div><p className="eyebrow">{game.category.name} · {game.developerName}</p><h2 className="mt-2 text-3xl font-black tracking-[-0.035em] text-app-text sm:text-4xl">{game.title}</h2><p className="mt-2 text-sm text-app-secondary">{game.tagline}</p></div>
            <div className="flex items-center gap-2 rounded-xl border border-amber-300/20 bg-amber-400/10 px-3 py-2"><Star size={16} className="text-amber-500" fill="currentColor" /><span className="text-sm font-bold text-app-text">{positive}%</span><span className="text-[11px] text-app-muted-text">positive</span></div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href={`/category/${game.category.slug}`} className="rounded-lg border border-app-line bg-app-accent-soft px-3 py-1.5 text-xs font-semibold text-app-accent hover:bg-app-hover">{game.category.name}</Link>
            {game.tags.map((tag) => <Link key={tag.id} href={`/tag/${tag.slug}`} className="rounded-lg border border-app-line bg-app-hover px-3 py-1.5 text-xs font-semibold text-app-secondary hover:border-app-line-strong hover:text-app-text">{tag.name}</Link>)}
          </div>

          <section className="mt-8"><h3 className="mb-3 text-lg font-bold text-app-text">About this game</h3><div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm]}>{game.description}</ReactMarkdown></div></section>
          {game.controlsGuide && <section className="mt-8"><h3 className="mb-3 text-lg font-bold text-app-text">Controls</h3><div className="rounded-xl border border-app-line bg-app-hover p-5"><div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm]}>{game.controlsGuide}</ReactMarkdown></div></div></section>}
          {game.screenshots.length > 1 && <section className="mt-8"><h3 className="mb-3 text-lg font-bold text-app-text">Screenshots</h3><div className="grid gap-3 sm:grid-cols-2">{game.screenshots.map((screenshot, index) => <div key={`${screenshot}-${index}`} className="relative aspect-video overflow-hidden rounded-xl border border-app-line"><Image src={screenshot} alt={`${game.title} screenshot ${index + 1}`} fill sizes="(max-width: 768px) 100vw, 45vw" className="object-cover" /></div>)}</div></section>}

          <section className="mt-10 border-t border-app-line pt-8">
            <div className="flex items-center justify-between"><h3 className="flex items-center gap-2 text-lg font-bold text-app-text"><MessageCircle size={18} className="text-app-accent" />Comments <span className="text-sm font-normal text-app-muted-text">{comments.length}</span></h3></div>
            {user ? (
              <form onSubmit={postComment} className="mt-5"><textarea value={commentBody} onChange={(event) => setCommentBody(event.target.value)} maxLength={1000} required rows={3} placeholder="Share your thoughts with the community..." className="portal-input resize-y" /><div className="mt-2 flex items-center justify-between"><span className="text-[11px] text-app-muted-text">{commentBody.length}/1,000</span><button type="submit" disabled={submittingComment || !commentBody.trim()} className="primary-button px-4 py-2.5 text-xs disabled:opacity-50">{submittingComment ? <LoaderCircle size={14} className="animate-spin" /> : null}Post comment</button></div></form>
            ) : (
              <button onClick={() => openAuth("login")} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-app-line-strong bg-app-hover px-4 py-5 text-sm text-app-muted-text transition hover:border-cyan-400/40 hover:text-app-accent"><MessageCircle size={17} />Sign in to join the conversation</button>
            )}
            <div className="mt-6 space-y-4">
              {comments.map((comment) => (
                <article key={comment.id} className="flex gap-3 rounded-xl border border-app-line bg-app-hover p-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-violet-400/80 to-indigo-600 text-xs font-black text-white">{comment.user.username.slice(0, 1).toUpperCase()}</span>
                  <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-bold text-app-text">{comment.user.username}</p>{comment.user.role === "ADMIN" && <span className="rounded bg-app-accent-soft px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-app-accent">Admin</span>}<time className="text-[11px] text-app-muted-text">{formatDate(comment.createdAt)}</time>{user && Number(comment.user.id) !== user.id && <button type="button" onClick={() => toggleFollow(Number(comment.user.id))} disabled={followPending !== null} className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold text-app-muted-text transition hover:bg-app-hover hover:text-app-accent disabled:opacity-50" aria-label={`${followingIds.has(Number(comment.user.id)) ? "Unfollow" : "Follow"} ${comment.user.username}`}>{followingIds.has(Number(comment.user.id)) ? <UserCheck size={12} /> : <UserPlus size={12} />}{followingIds.has(Number(comment.user.id)) ? "Following" : "Follow"}</button>}</div><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-app-secondary">{comment.body}</p></div>
                </article>
              ))}
              {!comments.length && <p className="py-6 text-center text-sm text-app-muted-text">No comments yet. Be the first to share your thoughts.</p>}
            </div>
          </section>
        </div>

        <aside className="space-y-4">
          <div className="surface-card p-5"><h3 className="mb-4 text-sm font-bold text-app-text">Game details</h3><dl className="space-y-4 text-sm">
            <div className="flex items-center gap-3"><Building2 size={16} className="text-app-muted-text" /><div><dt className="text-[11px] text-app-muted-text">Developer</dt><dd className="mt-0.5 font-semibold text-app-secondary">{game.developerName}</dd></div></div>
            <div className="flex items-center gap-3"><CalendarDays size={16} className="text-app-muted-text" /><div><dt className="text-[11px] text-app-muted-text">Released</dt><dd className="mt-0.5 font-semibold text-app-secondary">{formatDate(game.publishedAt)}</dd></div></div>
            <div className="flex items-center gap-3"><Gamepad2 size={16} className="text-app-muted-text" /><div><dt className="text-[11px] text-app-muted-text">Category</dt><dd className="mt-0.5 font-semibold text-app-secondary">{game.category.name}</dd></div></div>
            <div className="flex items-center gap-3">{game.supportsMobile ? <Smartphone size={16} className="text-emerald-500" /> : <Monitor size={16} className="text-app-muted-text" />}<div><dt className="text-[11px] text-app-muted-text">Best played on</dt><dd className="mt-0.5 font-semibold text-app-secondary">{game.supportsMobile ? "Desktop & mobile" : "Desktop"}</dd></div></div>
            <div className="flex items-center gap-3"><Heart size={16} className="text-rose-400" /><div><dt className="text-[11px] text-app-muted-text">Community rating</dt><dd className="mt-0.5 font-semibold text-app-secondary">{formatCompact(game.likesCount)} likes</dd></div></div>
          </dl></div>
          <div className="surface-card p-5">
            <div className="mb-4 flex items-center gap-2"><Trophy size={16} className="text-amber-500" /><h3 className="text-sm font-bold text-app-text">Leaderboard</h3></div>
            {leaderboard.length ? (
              <ol className="space-y-3">
                {leaderboard.map((entry) => (
                  <li key={entry.user.id} className={cn("flex items-center gap-3", user && Number(entry.user.id) === user.id && "rounded-lg bg-app-accent-soft px-2 py-1.5")}>
                    <span className="w-4 text-center text-xs font-black text-app-muted-text">{entry.rank}</span>
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-app-hover text-xs font-black text-app-secondary">{entry.user.username.slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-app-secondary">{entry.user.username}</span>
                    <span className="text-xs font-black tabular-nums text-amber-600 light:text-amber-700">{formatCompact(entry.score)}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="text-xs leading-5 text-app-muted-text">No ranked runs yet. Sign in and set the first score.</p>}
            <p className="mt-4 border-t border-app-line pt-3 text-[11px] leading-5 text-app-muted-text">{user ? "Your best score is saved automatically while you play." : "Sign in to save your best runs and climb the board."}</p>
          </div>
          <div className="rounded-xl border border-app-line bg-gradient-to-br from-app-accent-soft to-transparent p-5"><p className="text-sm font-bold text-app-accent">Play together</p><p className="mt-2 text-xs leading-5 text-app-muted-text">Challenge a friend to beat your score. Every run is a new chance to climb the leaderboard of your own life.</p><button onClick={share} className="secondary-button mt-4 w-full py-2.5 text-xs"><Share2 size={14} />Share this game</button></div>
        </aside>
      </div>

      {game.similarGames.length > 0 && <section className="mt-14 border-t border-app-line pt-9"><h2 className="mb-5 text-2xl font-bold tracking-tight text-app-text">You might also like</h2><GameGrid games={game.similarGames} /></section>}
      {recommendations.length > 0 && <section className="mt-14 border-t border-app-line pt-9"><h2 className="mb-5 text-2xl font-bold tracking-tight text-app-text">From players you follow</h2><p className="-mt-3 mb-5 text-sm text-app-muted-text">Discover favorites across your player network.</p><GameGrid games={recommendations} /></section>}
    </div>
  );
}
