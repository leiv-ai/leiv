const { lastLerret } = require("./plattform.cjs");

Object.defineProperty(globalThis, Symbol.for("leiv.figurbarn.lerret"), { value: lastLerret() });
