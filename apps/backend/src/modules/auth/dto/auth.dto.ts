import { Equals, IsBoolean, IsEmail, IsIn, IsInt, Min, Max, IsNotEmpty, IsOptional, IsString, MinLength, MaxLength } from 'class-validator';

export class RegisterDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsString()
  @IsNotEmpty()
  displayName!: string;

  @IsOptional()
  @IsString()
  inviteCode?: string;

  @Equals(true)
  privacyConsent!: boolean;
}

export class ChangePasswordDto {
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  inviteCode?: string;
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  currentPassword!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(1024)
  newPassword!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  displayName?: string;

  @Equals(undefined, { message: 'Email is the login and cannot be changed' })
  email?: never;
}

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string;
}

export class TwoFactorSetupDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  code?: string;
}

export class TwoFactorVerifyDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  password!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  code!: string;
}

export class UpdateAuthSettingsDto {
  @IsOptional()
  @IsBoolean()
  allowGuestDj?: boolean;

  @IsOptional()
  @IsBoolean()
  djAutoKeyLock?: boolean;

  @IsOptional()
  @IsBoolean()
  djAutoGain?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  djAutoGainStrength?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  shelfShakeSensitivity?: number;

  @IsOptional()
  @IsBoolean()
  shelfWaveEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  shelfSpinEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  shelfShuffleEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  allowGuestMixPlayback?: boolean;

  @IsOptional()
  @IsBoolean()
  adminTrackDownloadsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  playbackRequiresRegistration?: boolean;

  @IsOptional()
  @IsBoolean()
  registrationInviteRequired?: boolean;

  @IsOptional()
  @IsIn(['classic', 'shelf'])
  siteDesign?: 'classic' | 'shelf';
}
