import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { QueueStore } from './queue.store';

type Settings = Pick<
  AppConfigService,
  | 'waitingRoomEnabled'
  | 'waitingRoomAdmitPerMinute'
  | 'waitingRoomTokenTtlSeconds'
  | 'nodeEnv'
>;

@Injectable()
export class Admitter implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private readonly logger = new Logger(Admitter.name);

  constructor(
    @Inject(QueueStore)
    private readonly store: Pick<QueueStore, 'activeEvents' | 'admit'>,
    @Inject(AppConfigService) private readonly config: Settings,
  ) {}

  onModuleInit(): void {
    if (!this.config.waitingRoomEnabled || this.config.nodeEnv === 'test') {
      return;
    }
    this.timer = setInterval(() => {
      void this.tick().catch((error: unknown) => this.logger.error(error));
    }, 250);
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    if (!this.config.waitingRoomEnabled) return;
    const events = await this.store.activeEvents();
    const limits = {
      perMinute: this.config.waitingRoomAdmitPerMinute,
      ttlSeconds: this.config.waitingRoomTokenTtlSeconds,
    };
    await Promise.all(events.map((id) => this.store.admit(id, limits)));
  }
}
