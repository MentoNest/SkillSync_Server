import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';
import { PublicProfilesService } from '../profiles/public-profiles.service';
import { RequestVerificationDto, VerifyMentorDto } from './dto/verification.dto';
import {
  VerificationRequest,
  VerificationRequestStatus,
} from './verification-request.entity';

@Injectable()
export class VerificationService {
  constructor(
    @InjectRepository(MentorProfile)
    private readonly mentors: Repository<MentorProfile>,
    @InjectRepository(VerificationRequest)
    private readonly requests: Repository<VerificationRequest>,
    private readonly audit: AuditService,
    private readonly publicProfiles: PublicProfilesService,
  ) {}

  async verify(mentorId: string, adminId: string, dto: VerifyMentorDto) {
    const mentor = await this.getMentor(mentorId);
    mentor.isVerified = true;
    mentor.verifiedAt = new Date();
    mentor.verifiedBy = adminId;
    mentor.verificationMethods = dto.methods;
    mentor.verificationNotes = dto.notes ?? null;
    const saved = await this.mentors.save(mentor);

    await this.requests.update(
      { mentorId: mentor.id, status: VerificationRequestStatus.Pending },
      { status: VerificationRequestStatus.Approved },
    );
    await this.audit.record({
      action: 'mentor.verified',
      actorId: adminId,
      targetId: mentor.id,
      metadata: { methods: dto.methods },
    });
    await this.publicProfiles.invalidate(mentor.userId);
    return saved;
  }

  async revoke(mentorId: string, adminId: string) {
    const mentor = await this.getMentor(mentorId);
    mentor.isVerified = false;
    mentor.verifiedAt = null;
    mentor.verifiedBy = null;
    mentor.verificationMethods = null;
    mentor.verificationNotes = null;
    const saved = await this.mentors.save(mentor);

    await this.audit.record({
      action: 'mentor.verification_revoked',
      actorId: adminId,
      targetId: mentor.id,
    });
    await this.publicProfiles.invalidate(mentor.userId);
    return saved;
  }

  /** User-initiated: a mentor asks admins to review their profile. */
  async requestVerification(userId: string, dto: RequestVerificationDto) {
    const mentor = await this.mentors.findOne({ where: { userId } });
    if (!mentor) throw new NotFoundException('Mentor profile not found');
    if (mentor.isVerified) {
      throw new ConflictException('Mentor is already verified');
    }
    const pending = await this.requests.exists({
      where: { mentorId: mentor.id, status: VerificationRequestStatus.Pending },
    });
    if (pending) {
      throw new ConflictException('A verification request is already pending');
    }
    return this.requests.save(
      this.requests.create({
        mentorId: mentor.id,
        requestedBy: userId,
        message: dto.message ?? null,
      }),
    );
  }

  /** Admin dashboard: unverified mentors with a pending request. */
  listPending() {
    return this.requests.find({
      where: { status: VerificationRequestStatus.Pending },
      order: { createdAt: 'ASC' },
    });
  }

  private async getMentor(mentorId: string): Promise<MentorProfile> {
    const mentor = await this.mentors.findOne({ where: { id: mentorId } });
    if (!mentor) throw new NotFoundException('Mentor not found');
    return mentor;
  }
}
