import assert from "node:assert/strict";
import test from "node:test";
import { LruCache } from "../../src/lib/lru-cache.js";
import { SortedSet } from "../../src/lib/sorted-set.js";
import { consumeTokenBucket } from "../../src/lib/token-bucket.js";
import { RelationshipGraph } from "../../src/lib/graph.js";
import { SpatialHashGrid } from "../../games/prism-pilot/src/spatial-hash.js";
import { findAStarPath } from "../../games/void-rally/src/pathfinding.js";
import { FifoQueue, PriorityQueue } from "../../services/realtime/src/queues.js";
import { RoomRegistry } from "../../services/realtime/src/room-registry.js";
import { MatchmakingService } from "../../services/realtime/src/matchmaking.js";

test("LRU cache refreshes recency, expires entries, and evicts the least recently used key", () => {
  let now = 0;
  const cache = new LruCache<string, number>(2, 100, () => now);
  cache.set("a", 1);
  cache.set("b", 2);
  assert.equal(cache.get("a"), 1);
  cache.set("c", 3);
  assert.equal(cache.get("b"), undefined);
  assert.equal(cache.get("a"), 1);
  now = 101;
  assert.equal(cache.get("a"), undefined);
  assert.equal(cache.size, 1);
});

test("token bucket permits a bounded burst and refills continuously", () => {
  const first = consumeTokenBucket(undefined, 2, 0.01, 1_000);
  assert.equal(first.allowed, true);
  const second = consumeTokenBucket(first.state, 2, 0.01, 1_000);
  assert.equal(second.allowed, true);
  const blocked = consumeTokenBucket(second.state, 2, 0.01, 1_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterMs, 100);
  const refilled = consumeTokenBucket(blocked.state, 2, 0.01, 1_100);
  assert.equal(refilled.allowed, true);
  assert.equal(refilled.state.tokens, 0);
});

test("sorted set keeps descending order and never lowers an existing score", () => {
  const board = new SortedSet();
  board.add("player-a", 100);
  board.add("player-b", 250);
  board.add("player-c", 250);
  assert.deepEqual(board.range(), [
    { member: "player-b", score: 250 },
    { member: "player-c", score: 250 },
    { member: "player-a", score: 100 },
  ]);
  assert.equal(board.add("player-a", 50, true), false);
  assert.equal(board.score("player-a"), 100);
  assert.equal(board.add("player-a", 300, true), true);
  assert.equal(board.range(0, 0)[0]?.member, "player-a");
  assert.equal(board.remove("player-b"), true);
  assert.equal(board.size, 2);
});

test("FIFO and priority queues preserve their ordering contracts", () => {
  const fifo = new FifoQueue<number>();
  for (let value = 1; value <= 100; value += 1) fifo.enqueue(value);
  for (let value = 1; value <= 80; value += 1) assert.equal(fifo.dequeue(), value);
  assert.equal(fifo.size, 20);
  assert.equal(fifo.remove((value) => value === 90), 90);
  assert.equal(fifo.dequeue(), 81);

  const heap = new PriorityQueue<{ id: string; priority: number }>((left, right) => left.priority - right.priority);
  heap.push({ id: "low", priority: 10 });
  heap.push({ id: "high", priority: 1 });
  heap.push({ id: "middle", priority: 5 });
  assert.equal(heap.pop()?.id, "high");
  assert.equal(heap.remove((entry) => entry.id === "low")?.id, "low");
  assert.equal(heap.pop()?.id, "middle");
  assert.equal(heap.size, 0);
});

test("room registry deduplicates memberships and tracks unique online users", () => {
  const registry = new RoomRegistry();
  registry.registerSession("socket-a", 7);
  registry.registerSession("socket-b", 7);
  registry.registerSession("socket-c", null);
  assert.equal(registry.onlinePlayerCount, 1);
  assert.equal(registry.isUserOnline(7), true);
  const room = registry.createRoom(12);
  assert.equal(registry.join("socket-a", room.id), true);
  assert.equal(registry.join("socket-a", room.id), true);
  assert.equal(registry.getRoom(room.id)?.members.size, 1);
  registry.unregisterSession("socket-b");
  assert.equal(registry.isUserOnline(7), true);
  registry.unregisterSession("socket-a");
  assert.equal(registry.isUserOnline(7), false);
  assert.equal(registry.roomCount, 0);
});

test("matchmaking prevents duplicate queue entries and matches by game and skill", () => {
  const registry = new RoomRegistry();
  for (const socketId of ["a", "b", "c"]) registry.registerSession(socketId, null);
  const matchmaking = new MatchmakingService(registry, 50);
  matchmaking.enqueue({ socketId: "a", userId: 1, username: "A", gameId: 1, skill: 1_000 });
  const duplicate = matchmaking.enqueue({ socketId: "a", userId: 1, username: "A", gameId: 1, skill: 1_000 });
  assert.equal(duplicate.matches.length, 0);
  assert.equal(matchmaking.queueSize, 1);
  const otherGame = matchmaking.enqueue({ socketId: "b", userId: 2, username: "B", gameId: 2, skill: 1_010 });
  assert.equal(otherGame.matches.length, 0);
  const matched = matchmaking.enqueue({ socketId: "c", userId: 3, username: "C", gameId: 1, skill: 1_020 });
  assert.equal(matched.matches.length, 1);
  assert.equal(matched.matches[0]?.gameId, 1);
  assert.deepEqual(new Set(matched.matches[0]?.players.map((player) => player.socketId)), new Set(["a", "c"]));
  assert.equal(registry.getRoom(matched.matches[0]!.roomId)?.members.size, 2);
  assert.equal(matchmaking.queueSize, 1);
  assert.equal(matchmaking.cancel("b"), true);
  assert.equal(matchmaking.queueSize, 0);
});

test("matchmaking isolates same-skill buckets by game", () => {
  const registry = new RoomRegistry();
  for (const socketId of ["a", "b", "c"]) registry.registerSession(socketId, null);
  const matchmaking = new MatchmakingService(registry, 50);
  matchmaking.enqueue({ socketId: "a", userId: 1, username: "A", gameId: 1, skill: 1_000 });
  matchmaking.enqueue({ socketId: "b", userId: 2, username: "B", gameId: 2, skill: 1_000 });
  const matched = matchmaking.enqueue({ socketId: "c", userId: 3, username: "C", gameId: 1, skill: 1_010 });
  assert.equal(matched.matches.length, 1);
  assert.deepEqual(new Set(matched.matches[0]?.players.map((player) => player.socketId)), new Set(["a", "c"]));
  assert.equal(matchmaking.queueSize, 1);
});

test("spatial hash returns only nearby candidates without duplicates", () => {
  const grid = new SpatialHashGrid<{ id: string; x: number; y: number }>(32);
  const items = [
    { id: "near", x: 10, y: 10 },
    { id: "edge", x: 30, y: 30 },
    { id: "far", x: 200, y: 200 },
  ];
  grid.rebuild(items, (item) => item.x, (item) => item.y);
  const matches = grid.query(12, 12, 20);
  assert.deepEqual(new Set(matches.map((item) => item.id)), new Set(["near", "edge"]));
  grid.insert(items[0]!, 10, 10);
  assert.equal(grid.query(10, 10).filter((item) => item.id === "near").length, 1);
});

test("A* finds a detour around blocked cells and reports unreachable goals", () => {
  const path = findAStarPath(
    { x: 0, y: 0 },
    { x: 2, y: 2 },
    3,
    3,
    (x, y) => x === 1 && y <= 1,
  );
  assert.ok(path);
  assert.deepEqual(path[0], { x: 0, y: 0 });
  assert.deepEqual(path.at(-1), { x: 2, y: 2 });
  assert.equal(path.some((point) => point.x === 1 && point.y <= 1), false);
  assert.equal(findAStarPath({ x: 0, y: 0 }, { x: 2, y: 0 }, 3, 1, () => true), null);
});

test("relationship graph computes bounded BFS distances and shortest paths", () => {
  const graph = new RelationshipGraph<string>();
  graph.addEdge("me", "friend-a");
  graph.addEdge("me", "friend-b");
  graph.addEdge("friend-a", "game-x");
  graph.addEdge("friend-b", "game-y");
  graph.addEdge("friend-a", "friend-b");
  assert.equal(graph.edgeCount, 5);
  assert.deepEqual(graph.shortestPath("me", "game-x"), ["me", "friend-a", "game-x"]);
  const distances = graph.distancesFrom("me", 2);
  assert.equal(distances.get("game-x"), 2);
  assert.equal(distances.get("friend-b"), 1);
  assert.equal(graph.distancesFrom("me", 1).has("game-x"), false);
});
