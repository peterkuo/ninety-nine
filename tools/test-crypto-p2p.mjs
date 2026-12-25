// Gate 5: Mental Poker (SRA) Cryptographic & Progressive Draw + Discard Reshuffle Tests (2–6 Players)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MP = require('../mental-poker.js');
const Core = require('../ninetynine-core.js');

function testRng() {
  return n => new Uint8Array(crypto.randomBytes(n));
}

function isPrime(n, rounds = 36) {
  if (n < 2n) return false;
  for (const d of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n]) {
    if (n === d) return true;
    if (n % d === 0n) return false;
  }
  let d = n - 1n, s = 0;
  while ((d & 1n) === 0n) { d >>= 1n; s++; }
  for (let i = 0; i < rounds; i++) {
    const a = 2n + (BigInt('0x' + crypto.randomBytes(32).toString('hex')) % (n - 3n));
    let x = MP.modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let ok = false;
    for (let r = 1; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) { ok = true; break; }
    }
    if (!ok) return false;
  }
  return true;
}

assert.equal(MP.P, 2n * MP.Q + 1n);
assert.equal(isPrime(MP.Q, 32), true);
assert.equal(isPrime(MP.P, 32), true);

// All 52 encodings in Q_p (Legendre symbol == +1)
for (const h of MP.encodeCardDeck(52)) {
  assert.equal(MP.modPow(BigInt('0x' + h), MP.Q, MP.P), 1n);
}

// Mode A deal (5 cards each) + Mode B progressive draw pile for 2, 3, 4, 5, and 6 players!
for (const n of [2, 3, 4, 5, 6]) {
  const pids = Array.from({ length: n }, (_, i) => 'P' + i);
  const hs = 5;
  const session = MP.runFullProtocol(pids, { deckSize: 52, handSize: hs, rng: testRng() });
  const hands = session.dealHands();
  assert.equal(Object.values(hands).reduce((a, h) => a + h.length, 0), n * hs);
  assert.equal(session.plan.publicStock.length, 52 - n * hs);

  const drawn = [];
  for (let i = 0; i < 52 - n * hs; i++) {
    const fl = session.flipNextPublicCard();
    assert.ok(fl && fl.card >= 0 && fl.card < 52);
    drawn.push(fl.card);
  }
  assert.equal(session.flipNextPublicCard(), null);

  const all52 = [...Object.values(hands).flat(), ...drawn];
  assert.equal(new Set(all52).size, 52, `All 52 unique cards accounted for (${n}P)`);
  assert.equal(MP.verifyProofBundle(session.buildProofBundle()).ok, true);
}

// Discard Reshuffle SRA roundtrip (deckSize = 20 recycled public discards)
const reshufIds = Array.from({ length: 20 }, (_, i) => i + 5);
const reshufSession = MP.runFullProtocol(['P0', 'P1', 'P2', 'P3'], { deckSize: reshufIds.length, handSize: 0, rng: testRng() });
const reshufOut = [];
let fl;
while ((fl = reshufSession.flipNextPublicCard()) !== null) reshufOut.push(reshufIds[fl.card]);
assert.equal(reshufOut.length, reshufIds.length);
assert.deepEqual(reshufOut.slice().sort((a, b) => a - b), reshufIds.slice().sort((a, b) => a - b));
assert.equal(MP.verifyProofBundle(reshufSession.buildProofBundle()).ok, true);

// Voluntary leave handover decrypts remaining stock
const s4 = MP.runFullProtocol(['P0', 'P1', 'P2', 'P3'], { deckSize: 52, handSize: 5, rng: testRng() });
s4.dealHands();
for (let i = 0; i < 8; i++) s4.flipNextPublicCard();
const remainingSlots = s4.plan.publicStock.slice(8);
const handover = MP.exportRemainingKeys(s4.participants[2], remainingSlots);
const aiStandIn = { deckSize: 52, cardKeys: [] };
MP.importSeatKeys(aiStandIn, handover);
const lookup = MP.buildCardLookup(52);
for (const slot of remainingSlots) {
  const ds = [
    s4.participants[0].cardKeys[slot].d,
    s4.participants[1].cardKeys[slot].d,
    aiStandIn.cardKeys[slot].d,
    s4.participants[3].cardKeys[slot].d
  ];
  assert.ok(MP.unsealSlotCard(s4.relockedDeck, slot, ds, lookup) >= 0);
}

// Partial keys MUST fail
const sealedSlot = remainingSlots[0];
const only3 = [s4.participants[0].cardKeys[sealedSlot].d, s4.participants[1].cardKeys[sealedSlot].d, s4.participants[3].cardKeys[sealedSlot].d];
assert.throws(() => MP.unsealSlotCard(s4.relockedDeck, sealedSlot, only3, lookup));

// Adversarial tamper checks (5/5 must reject)
const proof = s4.buildProofBundle();
const bad1 = structuredClone(proof); bad1.primeHex = 'ff'; assert.equal(MP.verifyProofBundle(bad1).ok, false);
const bad2 = structuredClone(proof); bad2.participants[0].outerKey.e = '3'; assert.equal(MP.verifyProofBundle(bad2).ok, false);
const bad3 = structuredClone(proof); bad3.shuffleTranscript[1][0] = bad3.shuffleTranscript[1][1]; assert.equal(MP.verifyProofBundle(bad3).ok, false);
const bad4 = structuredClone(proof); const tmp = bad4.relockTranscript[2][0]; bad4.relockTranscript[2][0] = bad4.relockTranscript[2][1]; bad4.relockTranscript[2][1] = tmp; assert.equal(MP.verifyProofBundle(bad4).ok, false);
const bad5 = structuredClone(proof); bad5.participants[1].cardKeys[3].d = bad5.participants[1].cardKeys[4].d; assert.equal(MP.verifyProofBundle(bad5).ok, false);

// Spectator filter MUST block private keys & handovers
assert.equal(MP.sanitizeForSpectator({ type: 'mp_card_key', scope: 'private', d: 'aa' }), null);
assert.equal(MP.sanitizeForSpectator({ type: 'mp_hand_private', hand: [1, 2] }), null);
assert.equal(MP.sanitizeForSpectator({ type: 'mp_key_handover', handover: {} }), null);
assert.ok(MP.sanitizeForSpectator({ type: 'mp_card_key', scope: 'public', card: 5 }));

// Verify peer prefix independence
const P2P = require('../p2p-net.js');
assert.equal(P2P.PEER_PREFIX, 'taione-n99-');
assert.ok(P2P.MAX_SPECTATORS === 8);
assert.ok(P2P.RECONNECT_WINDOW_MS >= 60000 && P2P.RECONNECT_WINDOW_MS <= 120000);
void Core;

console.log('PASS crypto-p2p: safe-prime-257=OK, Qp=OK, modeA+modeB(2-6P)=OK, discard-reshuffle-SRA=OK, handover=OK, tamper-reject=5/5, spectator=OK, prefix=taione-n99-');
