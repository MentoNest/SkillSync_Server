import { MenteeProfile, SkillLevel } from './mentee-profile.entity';

describe('MenteeProfile', () => {
  it('tracks completion from the filled optional fields', () => {
    const profile = new MenteeProfile();
    profile.learningGoals = 'Learn distributed systems';
    profile.skillLevel = SkillLevel.Beginner;
    profile.interests = ['rust'];

    const baseline = profile.completionPercentage;
    expect(baseline).toBeGreaterThan(0);
    expect(baseline).toBeLessThan(100);

    profile.goals = ['Ship a service'];
    profile.preferredMentoringStyles = ['technical_skills'];
    profile.timeCommitmentHoursPerWeek = 5;
    profile.professionalBackground = 'Backend engineer';
    profile.jobTitle = 'Engineer';
    profile.industry = 'Software';
    profile.portfolioLinks = ['https://github.com/example'];

    expect(profile.completionPercentage).toBe(100);
  });

  it('does not count empty arrays as filled', () => {
    const profile = new MenteeProfile();
    profile.learningGoals = '';
    profile.interests = [];
    profile.goals = [];
    expect(profile.completionPercentage).toBe(0);
  });
});
