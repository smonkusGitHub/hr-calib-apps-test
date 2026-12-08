import { describe, expect, it } from "vitest";
import { classifyMovement, summarizeMovement, MOVEMENT_ORDER } from "./movement";

describe("classifyMovement", () => {
  it("treats drops that stay at 3+ as natural regression", () => {
    expect(classifyMovement(5, 4)).toBe("naturalRegression");
    expect(classifyMovement(4, 3)).toBe("naturalRegression");
  });

  it("treats drops below 3 as decline when not sustained under", () => {
    expect(classifyMovement(5, 2)).toBe("fallingStar");
    expect(classifyMovement(3, 1)).toBe("declined");
  });

  it("routes 1→3 and 2→3 as lifted to performing", () => {
    expect(classifyMovement(1, 3)).toBe("liftedToPerforming");
    expect(classifyMovement(2, 3)).toBe("liftedToPerforming");
    expect(classifyMovement(2, 4)).toBe("breakthrough");
    expect(classifyMovement(3, 3)).toBe("performing");
  });

  it("routes both years below 3 as sustained underperformer", () => {
    expect(classifyMovement(1, 1)).toBe("sustainedUnderperformer");
    expect(classifyMovement(2, 2)).toBe("sustainedUnderperformer");
    expect(classifyMovement(1, 2)).toBe("sustainedUnderperformer");
    expect(classifyMovement(2, 1)).toBe("sustainedUnderperformer");
  });
});

describe("summarizeMovement", () => {
  it("uses the five-point flat band", () => {
    const pairs = Array(5).fill({ ly: 3, cy: 4 }).concat(Array(5).fill({ ly: 4, cy: 2 })).concat(Array(10).fill({ ly: 3, cy: 3 }));
    expect(summarizeMovement(pairs).verdict).toBe("Flat");
  });
});


it("classifies all high-to-low falls once and places Falling Star between Lifted and Underperforming", () => {
  for (const ly of [4,5]) for (const cy of [1,2]) expect(classifyMovement(ly,cy)).toBe('fallingStar');
  expect(classifyMovement(4,3)).toBe('naturalRegression');
  expect(classifyMovement(3,2)).toBe('declined');
  expect(classifyMovement(2,1)).toBe('sustainedUnderperformer');
  expect(classifyMovement(null,2)).toBe("declined");
  expect(classifyMovement(5,null)).toBeNull();
  const summary=summarizeMovement([1,2,3,4,5].flatMap(ly=>[1,2,3,4,5].map(cy=>({ly,cy}))));
  expect(summary.counts.fallingStar).toBe(4);
  expect(Object.values(summary.counts).reduce((a,b)=>a+b,0)).toBe(25);
  expect(summarizeMovement([{ly:5,cy:2}]).verdict).toBe('Declined');
  expect(MOVEMENT_ORDER.slice(MOVEMENT_ORDER.indexOf('liftedToPerforming'),MOVEMENT_ORDER.indexOf('declined')+1)).toEqual(['liftedToPerforming','fallingStar','declined']);
});


it("places ratings without history in current-performance groups and counts No Rating separately",()=>{
  expect(classifyMovement(null,1)).toBe('declined');
  expect(classifyMovement(null,2)).toBe('declined');
  expect(classifyMovement(null,3)).toBe('performing');
  expect(classifyMovement(null,4)).toBe('emerging');
  expect(classifyMovement(null,5)).toBe('emerging');
  expect(classifyMovement(null,null)).toBeNull();
  const summary=summarizeMovement([{ly:5,cy:2},{ly:null,cy:4},{ly:3,cy:null},{ly:null,cy:null},{ly:4,cy:5,excluded:true}]);
  expect(summary.noRating).toBe(3);
  expect(summary.rated).toBe(2);
  expect(summary.compared).toBe(1);
  expect(summary.counts.emerging).toBe(1);
  expect(summary.pct.emerging).toBe(50);
  expect(summary.pct.fallingStar).toBe(50);
  expect(summary.verdict).toBe('Declined');
  expect(summarizeMovement([{ly:null,cy:5}]).verdict).toBe('No data');
});


it("separates emerging, breakthrough, lifted and sustained high without double counting",()=>{
  expect(classifyMovement(3,4)).toBe('emerging');expect(classifyMovement(3,5)).toBe('emerging');
  for (const ly of [1,2]) {
    expect(classifyMovement(ly,3)).toBe('liftedToPerforming');
    for (const cy of [4,5]) expect(classifyMovement(ly,cy)).toBe('breakthrough');
  }
  expect(classifyMovement(4,5)).toBe('sustainedHigh');expect(classifyMovement(5,4)).toBe('naturalRegression');
  expect(classifyMovement(null,4)).toBe('emerging');
  const summary=summarizeMovement([1,2,3,4,5].flatMap(ly=>[1,2,3,4,5].map(cy=>({ly,cy}))));
  expect(summary.counts.emerging).toBe(2);expect(summary.counts.breakthrough).toBe(4);expect(summary.counts.liftedToPerforming).toBe(2);expect(summary.counts.sustainedHigh).toBe(3);
  expect(Object.values(summary.counts).reduce((a,b)=>a+b,0)).toBe(25);
  expect(summarizeMovement([{ly:4,cy:5}]).verdict).toBe('Improved');
});
