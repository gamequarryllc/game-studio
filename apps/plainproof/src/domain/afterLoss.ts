import { claimedItems } from './actions';
import { displayYmd, fromYmd, toYmd } from './dates';
import { plural } from './selectors';
import { AFTER_LOSS_STEPS, type AfterLossStep, type Claim, type Doc } from './types';

// The first days after a loss: general reminders of what a standard policy asks
// of the person, as their own checklist. Not the insurer's instructions. The standard homeowners form (ISO HO 00 03, Duties After
// Loss) asks them to show the damaged property, keep it, tell the police about a
// theft, prepare the inventory, and send a signed, sworn proof of loss within 60
// days of the insurer asking for one. A state regulator (Texas) adds: photograph
// the damage before any repairs.

export interface AfterLossStepView {
  key: AfterLossStep;
  title: string;
  body: string;
  done: boolean;
  /** A line about where it stands, worked out from the claim ("2 of 3 damaged items have photos"). */
  status: string | null;
  /** Whether the status line is good news (all photographed, still in time) or something to do. */
  statusTone: 'ok' | 'todo';
}

/** Days the standard policy gives for the sworn proof of loss, counted from the insurer's request. */
export const PROOF_OF_LOSS_DAYS = 60;

/** "2027-01-29": when the sworn proof of loss is due, 60 days after the insurer asked. */
export function proofDueYmd(claim: Pick<Claim, 'proofAskedOn'>): string | null {
  if (!claim.proofAskedOn) return null;
  const d = fromYmd(claim.proofAskedOn);
  d.setDate(d.getDate() + PROOF_OF_LOSS_DAYS);
  return toYmd(d);
}

/** Whether a theft is part of this claim, so the police step applies. Unknown (no cause, nothing marked yet) counts as maybe. */
function maybeTheft(doc: Doc, claim: Claim): boolean {
  if (claim.cause === 'theft' || claim.cause === 'vandalism') return true;
  if (claim.items.some((e) => e.loss === 'stolen')) return true;
  return claim.cause === null && claim.items.length === 0;
}

export function afterLossSteps(doc: Doc, claim: Claim, now: number): AfterLossStepView[] {
  const items = claimedItems(doc, claim.id);
  // Damage photos matter for what was damaged or destroyed; a stolen thing has no damage to show.
  const showable = items.filter((i) => i.loss === 'damaged' || i.loss === 'destroyed');
  const photographed = showable.filter((i) => i.damagePhotos.length > 0).length;
  const due = proofDueYmd(claim);
  const today = toYmd(new Date(now));

  const all: Record<AfterLossStep, Omit<AfterLossStepView, 'key' | 'done' | 'statusTone'> & { statusTone?: 'ok' | 'todo' }> = {
    photos: {
      title: 'Photograph the damage before you clean up',
      body: 'Before anything is repaired or thrown out. Add the photos to each item: open it from the list below and tap Add damage photos.',
      status: showable.length === 0 ? null : `${photographed} of ${plural(showable.length, 'damaged item')} ${showable.length === 1 ? 'has' : 'have'} photos of the damage`,
      statusTone: photographed === showable.length ? 'ok' : 'todo',
    },
    keep: {
      title: 'Keep the damaged things',
      body: 'Don’t throw them out until the adjuster has seen them or says you can. Photograph anything that has to go, like spoiled food.',
      status: null,
    },
    police: {
      title: 'Report a theft to the police',
      body: 'Insurers ask for the police report number: write it in What happened. Police can only trace a stolen item by its serial number.',
      status: null,
    },
    form: {
      title: 'Ask your insurer for their inventory form',
      body: 'Most send their own spreadsheet. The claim spreadsheet below has the same columns in the same order, so you can copy them across.',
      status: null,
    },
    proof: {
      title: 'Note when they ask for a proof of loss',
      body: `It is a signed, sworn form, usually due ${PROOF_OF_LOSS_DAYS} days after they ask for it. Enter the date they asked to see roughly when.`,
      status: due ? (due < today ? `${PROOF_OF_LOSS_DAYS} days passed on ${displayYmd(due)}. Ask your insurer if you need more time.` : `Usually due around ${displayYmd(due)}. Your insurer’s letter gives the real date.`) : null,
      statusTone: due && due < today ? 'todo' : 'ok',
    },
  };

  return AFTER_LOSS_STEPS.filter((k) => k !== 'police' || maybeTheft(doc, claim)).map((key) => ({
    key,
    ...all[key],
    statusTone: all[key].statusTone ?? 'ok',
    done: key in claim.steps || (key === 'proof' && claim.proofAskedOn !== null),
  }));
}
