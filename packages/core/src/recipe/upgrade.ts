/**
 * Converts recipes of version 1 (PDF Bastion 0.1 to 0.4) to the current version, so that stored
 * recipes keep giving the same result. This list is closed: it describes what changed between
 * version 1 and version 2, and nothing else.
 *
 * Only the names move here. Values are checked afterwards, by each operation, so a value of the
 * wrong type is passed on as it is.
 */
type Args = Readonly<Record<string, unknown>>;

/** @internal */
export interface Step {
  readonly op: string;
  readonly args: Args;
}

const OPERATIONS: ReadonlyMap<string, string> = new Map([
  ['extract', 'extractPages'],
  ['addAnnotation', 'addAnnotations'],
  ['addFormField', 'addFormFields'],
]);

/** `args` with the option `from` under the name `to`, its value converted. */
function rename(
  args: Args,
  from: string,
  to: string,
  convert: (value: unknown) => unknown = (value) => value,
): Args {
  if (!Object.hasOwn(args, from)) return args;
  const { [from]: value, ...rest } = args;
  return { ...rest, [to]: convert(value) };
}

/** Angles were counter-clockwise. `0 - angle` rather than `-angle`: no negative zero. */
const opposite = (angle: unknown): unknown => (typeof angle === 'number' ? 0 - angle : angle);

const isObject = (value: unknown): value is Args =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const ARGUMENTS: ReadonlyMap<string, (args: Args) => Args> = new Map([
  ['addText', (args: Args) => rename(args, 'rotate', 'rotate', opposite)],
  ['watermark', (args: Args) => rename(args, 'rotate', 'rotate', opposite)],
  ['pageNumbers', (args: Args) => rename(args, 'startAt', 'start')],
  ['sanitize', (args: Args) => rename(args, 'embeddedFiles', 'attachments')],
  [
    'signVisual',
    (args: Args) =>
      rename(args, 'page', 'pages', (page) => (typeof page === 'number' ? [page] : page)),
  ],
  [
    'redact',
    (args: Args) =>
      rename(args, 'areas', 'areas', (areas) =>
        Array.isArray(areas)
          ? areas.map((item: unknown) => (isObject(item) ? rename(item, 'rect', 'area') : item))
          : areas,
      ),
  ],
]);

/** A step of version 1, as version 2 writes it. @internal */
export function upgradeStep({ op, args }: Step): Step {
  return { op: OPERATIONS.get(op) ?? op, args: ARGUMENTS.get(op)?.(args) ?? args };
}
