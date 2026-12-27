import {
  ChangeMessageVisibilityCommand,
  DeleteMessageBatchCommand,
  ReceiveMessageCommand,
} from '@aws-sdk/client-sqs';
import type { SQSEvent } from 'aws-lambda';
import { SqsPoller, SqsVisibilityDelayer } from './sqs.js';

/** SQS de mentira: responde según el comando y anota lo que se le pidió. */
function fakeSqs(
  messages: { MessageId: string; ReceiptHandle: string; Body: string; Attributes?: object }[],
) {
  const sent: unknown[] = [];
  let failNext = 0;
  return {
    sent,
    failTimes: (n: number) => {
      failNext = n;
    },
    send: async (command: unknown) => {
      sent.push(command);
      if (failNext > 0) {
        failNext--;
        throw new Error('LocalStack apagado');
      }
      if (command instanceof ReceiveMessageCommand) return { Messages: messages.splice(0) };
      return {};
    },
  };
}

const logger = () => {
  const lines: string[] = [];
  return { lines, info: (m: string) => lines.push(m), error: (m: string) => lines.push(m) };
};

describe('SqsVisibilityDelayer', () => {
  it('cambia la visibilidad del mensaje', async () => {
    const sqs = fakeSqs([]);
    await new SqsVisibilityDelayer(sqs, 'http://q').delay('rh-1', 90);
    const [command] = sqs.sent as ChangeMessageVisibilityCommand[];
    expect(command).toBeInstanceOf(ChangeMessageVisibilityCommand);
    expect(command?.input).toEqual({
      QueueUrl: 'http://q',
      ReceiptHandle: 'rh-1',
      VisibilityTimeout: 90,
    });
  });
});

describe('SqsPoller', () => {
  it('pasa los mensajes como un SQSEvent y borra solo los que salieron bien', async () => {
    const sqs = fakeSqs([
      {
        MessageId: 'm1',
        ReceiptHandle: 'rh-1',
        Body: 'a',
        Attributes: { ApproximateReceiveCount: '2' },
      },
      { MessageId: 'm2', ReceiptHandle: 'rh-2', Body: 'b' },
    ]);
    let seen: SQSEvent | undefined;
    const poller = new SqsPoller(
      sqs,
      'http://q',
      async (event) => {
        seen = event;
        return { batchItemFailures: [{ itemIdentifier: 'm2' }] };
      },
      logger(),
      0,
    );

    expect(await poller.pollOnce()).toEqual({ received: 2, failed: 1 });
    expect(
      seen?.Records.map((r) => [r.messageId, r.body, r.attributes.ApproximateReceiveCount]),
    ).toEqual([
      ['m1', 'a', '2'],
      ['m2', 'b', '1'],
    ]);
    const deleted = sqs.sent.find(
      (c) => c instanceof DeleteMessageBatchCommand,
    ) as DeleteMessageBatchCommand;
    expect(deleted.input.Entries).toEqual([{ Id: '0', ReceiptHandle: 'rh-1' }]);
  });

  it('sin mensajes no llama al manejador', async () => {
    const sqs = fakeSqs([]);
    let calls = 0;
    const poller = new SqsPoller(
      sqs,
      'http://q',
      async () => {
        calls++;
        return { batchItemFailures: [] };
      },
      logger(),
      0,
    );
    expect(await poller.pollOnce()).toEqual({ received: 0, failed: 0 });
    expect(calls).toBe(0);
  });

  it('si la cola no responde, avisa una vez y sigue intentando hasta que la detienen', async () => {
    const sqs = fakeSqs([]);
    sqs.failTimes(2);
    const log = logger();
    const stop = new AbortController();
    const poller = new SqsPoller(
      sqs,
      'http://q',
      async () => ({ batchItemFailures: [] }),
      {
        info: (m) => {
          log.info(m);
          stop.abort();
        },
        error: log.error,
      },
      0,
    );
    await poller.run(stop.signal, 1);
    expect(log.lines).toEqual([
      'No se pudo leer la cola (se reintentará): LocalStack apagado',
      'La cola volvió a responder',
    ]);
  });

  it('se detiene sin error si la cancelan mientras espera', async () => {
    const stop = new AbortController();
    const sqs = {
      send: async () => {
        stop.abort();
        throw new Error('aborted');
      },
    };
    const log = logger();
    await new SqsPoller(sqs, 'http://q', async () => ({ batchItemFailures: [] }), log, 0).run(
      stop.signal,
      1,
    );
    expect(log.lines).toEqual([]);
  });
});
