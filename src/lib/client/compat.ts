/**
 * The few browser APIs that iOS 15 / Safari 15.0 lacks and Japa uses (docs/HOSTING.md "Supported browsers"), filled in when
 * they are missing. Imported first by src/hooks.client.ts, before any page code runs. Nothing here replaces a method a
 * browser already has, and nothing is loaded from the network: no inline script, nothing for the CSP to allow.
 * The list is what a grep of the built client finds (.qa/fx/tools/safari15.mjs): Object.hasOwn and .at(). Another API
 * newer than Safari 15.0 in client code (findLast, toSorted, structuredClone, crypto.randomUUID, AbortSignal.timeout, the
 * Set methods ...) is replaced in the source, or filled in here, or that check fails the build.
 */
const put = (target: object, name: string, value: unknown): void => {
	try {
		Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false });
	} catch {
		/* a frozen realm: the page then fails where it would have anyway */
	}
};

// Object.hasOwn (Safari 15.4)
if (typeof Object.hasOwn !== 'function') {
	put(Object, 'hasOwn', (o: object, k: PropertyKey): boolean => Object.prototype.hasOwnProperty.call(o, k));
}

// .at() on arrays, strings and typed arrays (Safari 15.4)
function at(this: ArrayLike<unknown>, i: number): unknown {
	const n = this.length;
	let k = Math.trunc(i) || 0;
	if (k < 0) k += n;
	return k < 0 || k >= n ? undefined : this[k];
}
const TypedArray = Object.getPrototypeOf(Int8Array) as { prototype: object };
for (const proto of [Array.prototype, String.prototype, TypedArray.prototype] as { at?: unknown }[]) {
	if (typeof proto.at !== 'function') put(proto, 'at', at);
}

export {};
