import { describe, expect, it } from "vitest";
import { changeTone, digitRolls, lerpYs, resample } from "@/lib/motion";

describe("resample", () => {
  it("tiene gli estremi e interpola in mezzo", () => {
    expect(resample([0, 10], 5)).toEqual([0, 2.5, 5, 7.5, 10]);
    expect(resample([0, 5, 10], 2)).toEqual([0, 10]);
  });
  it("con un punto solo fa una linea piatta", () => expect(resample([7], 3)).toEqual([7, 7, 7]));
  it("verso un punto solo prende l'ultimo", () => expect(resample([1, 2, 3], 1)).toEqual([3]));
  it("senza punti non inventa niente", () => expect(resample([], 3)).toEqual([]));
});

describe("lerpYs", () => {
  it("parte dalla prima serie e arriva alla seconda", () => {
    expect(lerpYs([0, 10], [10, 20], 0)).toEqual([0, 10]);
    expect(lerpYs([0, 10], [10, 20], 0.5)).toEqual([5, 15]);
    expect(lerpYs([0, 10], [10, 20], 1)).toEqual([10, 20]);
  });
});

describe("digitRolls", () => {
  it("solo le cifre cambiate, contate da destra", () => {
    expect(digitRolls("1.234,56 €", "1.254,56 €")).toEqual([null, null, 3, null, null, null]);
  });
  it("una cifra in più parte da zero", () => {
    expect(digitRolls("999,00 €", "1.000,00 €")).toEqual([0, 9, 9, 9, null, null]);
  });
  it("niente da girare se l'importo è lo stesso", () => {
    expect(digitRolls("10,00 €", "10,00 €")).toEqual([null, null, null, null]);
  });
});

describe("changeTone", () => {
  it("su è bene, o male se è un costo", () => {
    expect(changeTone(1, 2, "up")).toBe("positive");
    expect(changeTone(2, 1, "up")).toBe("negative");
    expect(changeTone(1, 2, "down")).toBe("negative");
    expect(changeTone(-5, -2, "up")).toBe("positive");
  });
  it("sotto il centesimo non è cambiato niente", () => expect(changeTone(1, 1.004, "up")).toBeNull());
});
