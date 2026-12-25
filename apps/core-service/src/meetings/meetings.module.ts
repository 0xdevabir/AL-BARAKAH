import { Module } from '@nestjs/common';
import { MailService } from '@albarakah/nest-common';
import { Alerts } from '../notifications/alerts.js';
import { PushModule } from '../notifications/push.js';
import { StorageModule } from '../storage/storage.module.js';
import { CallsController, CallsService, GuestCallsController } from './calls.controller.js';
import { ChatController, ChatService, GuestChatController } from './chat.controller.js';
import { GoogleCalendar } from './google-calendar.js';
import { MeetingsController } from './meetings.controller.js';
import { MeetingsService } from './meetings.service.js';
import { ShareController } from './share.controller.js';

/** Audio calls, scheduled calls, patient-doctor chat (also on the patient's own phone) and the QR share page. */
@Module({
  imports: [StorageModule, PushModule],
  controllers: [MeetingsController, ChatController, GuestChatController, CallsController, GuestCallsController, ShareController],
  providers: [GoogleCalendar, MeetingsService, ChatService, CallsService, Alerts, MailService],
  exports: [MeetingsService, Alerts, GoogleCalendar],
})
export class MeetingsModule {}
