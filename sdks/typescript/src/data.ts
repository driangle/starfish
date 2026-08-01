import { StarfishError, type StarfishFrame } from "./types.js";
import type { SaveOptions, DataResult, DataOp } from "./data-types.js";
import type { Connection } from "./connection.js";
import type { Session } from "./session.js";
import { nextId } from "./id.js";
import { EventStream } from "./emitter.js";
import { MAX_DATA_VALUE_SIZE, validatePayloadSize } from "./limits.js";
import { validateSerializable } from "./validate.js";
import { requireIdentifier } from "./identifiers.js";
import { requirePayload, requireString, requireNumber } from "./parse.js";

export class Data {
  private connection: Connection;
  private session: Session;
  private dataStreams = new Map<string, EventStream<DataResult>>();

  readonly changed$ = new EventStream<DataResult>();

  constructor(connection: Connection, session: Session) {
    this.connection = connection;
    this.session = session;
  }

  handleFrame(frame: StarfishFrame): void {
    if (frame.header.resource === "data" && frame.header.method === "changed" && frame.payload) {
      const result: DataResult = {
        key: frame.payload.key as string,
        scope: frame.payload.scope as "self" | "session",
        data: frame.payload.data,
        version: frame.payload.version as number,
        op: frame.payload.op as DataOp | undefined,
        updatedBy: frame.payload.updatedBy as string | undefined,
      };
      this.changed$.emit(result);

      const stream = this.dataStreams.get(result.key);
      if (stream) {
        stream.emit(result);
      }
    }
  }

  key$(key: string): EventStream<DataResult> {
    let stream = this.dataStreams.get(key);
    if (!stream) {
      stream = new EventStream<DataResult>();
      this.dataStreams.set(key, stream);
    }
    return stream;
  }

  async save(options: SaveOptions): Promise<DataResult> {
    const sessionName = this.requireSession();
    requireIdentifier(options.key, "Data key");

    if (options.data !== undefined) {
      validateSerializable(options.data, "Data value");
      const json = JSON.stringify(options.data);
      validatePayloadSize(json, MAX_DATA_VALUE_SIZE, "Data value");
    }

    const payload: any = {
      key: options.key,
      scope: options.scope,
      op: options.op,
    };
    if (options.data !== undefined) payload.data = options.data;
    if (options.expectedVersion !== undefined) payload.expectedVersion = options.expectedVersion;

    const frame: StarfishFrame = {
      header: {
        id: nextId("dsave"),
        resource: "data",
        method: "save",
        kind: "request",
        session: sessionName,
      },
      payload,
    };

    const response = await this.connection.sendAndWait(frame);
    return this.toDataResult(response, "Data save");
  }

  async get(options: { key: string; scope: "self" | "session" }): Promise<DataResult> {
    const sessionName = this.requireSession();
    requireIdentifier(options.key, "Data key");
    const frame: StarfishFrame = {
      header: {
        id: nextId("dget"),
        resource: "data",
        method: "get",
        kind: "request",
        session: sessionName,
      },
      payload: { key: options.key, scope: options.scope },
    };

    const response = await this.connection.sendAndWait(frame);
    return this.toDataResult(response, "Data get");
  }

  /** Validates an untrusted data response into a typed {@link DataResult}. */
  private toDataResult(response: StarfishFrame, context: string): DataResult {
    const payload = requirePayload(response, context);
    const scope = requireString(payload, "scope", context);
    if (scope !== "self" && scope !== "session") {
      throw new StarfishError("MALFORMED_RESPONSE", `${context}: unexpected scope "${scope}"`);
    }
    return {
      key: requireString(payload, "key", context),
      scope,
      data: payload.data,
      version: requireNumber(payload, "version", context),
    };
  }

  private requireSession(): string {
    const session = this.session.current;
    if (!session) {
      throw new StarfishError("NO_SESSION", "Not in a session. Call join() first.");
    }
    return session;
  }
}
