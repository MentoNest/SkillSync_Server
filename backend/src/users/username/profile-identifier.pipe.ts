import { Injectable, PipeTransform } from '@nestjs/common';
import { UsernameService } from './username.service';

/**
 * Use on a `:identifier` route param so `/profiles/:identifier` accepts either
 * a user id or a username and hands the controller the user id.
 */
@Injectable()
export class ProfileIdentifierPipe implements PipeTransform<string, Promise<string>> {
  constructor(private readonly usernames: UsernameService) {}

  transform(value: string): Promise<string> {
    return this.usernames.resolveUserId(value);
  }
}
