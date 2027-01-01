# frozen_string_literal: true

# Idempotent JoIn™ branding, open sign-ups, SiteUpload icons, and OAuth2 Creator Studio registration.
# Run via: docker compose exec -T web bundle exec rails runner - < /opt/join-mastodon/cfg/bootstrap-join.rb

Setting.site_title = 'JoIn'
Setting.site_short_description = 'JoIn™ — Connect, share, create, and earn. © 2027 Demure Platforms Inc.'
Setting.site_description = 'JoIn™ is the social and creator video platform operated by Demure Platforms Inc. Share posts, publish premium videos, launch memberships, and earn directly from your audience. © 2027 Demure Platforms Inc. All rights reserved.'
Setting.registrations_mode = 'open'
Setting.theme_color = 'indigo'

contact_email = ENV['JOIN_CONTACT_EMAIL'].to_s.strip
Setting.site_contact_email = contact_email unless contact_email.empty?

branding_dir = '/opt/mastodon/public/join-branding'
uploads = [
  ['favicon', File.join(branding_dir, 'icon-512.png')],
  ['app_icon', File.join(branding_dir, 'app-icon-512.png')],
  ['thumbnail', File.join(branding_dir, 'og-image.png')],
]

uploads.each do |var, path|
  unless File.exist?(path)
    warn "SKIP #{var}: missing #{path}"
    next
  end
  upload = SiteUpload.find_or_initialize_by(var: var)
  File.open(path, 'rb') do |file|
    upload.file = file
    upload.save!
  end
  puts "SITE_UPLOAD_OK var=#{var} bytes=#{File.size(path)} url=#{upload.file.url}"
end

# Idempotently ensure OAuth2 application exists for JoIn Creator Studio (same-origin sign-in)
redirect_uri = "https://#{ENV.fetch('LOCAL_DOMAIN', 'join.demuregram.org')}/api/creators/auth/callback"
app = Doorkeeper::Application.find_or_initialize_by(name: 'JoIn Creator Studio')
app.redirect_uri = redirect_uri
app.scopes = 'read write:media write:statuses'
app.confidential = true
app.save!

oauth_out = ENV['JOIN_OAUTH_OUT'].to_s.strip
if !oauth_out.empty? && File.directory?(File.dirname(oauth_out))
  File.write(oauth_out, "JOIN_OAUTH_CLIENT_ID=#{app.uid}\nJOIN_OAUTH_CLIENT_SECRET=#{app.secret}\n")
  File.chmod(0o600, oauth_out)
  puts "OAUTH_APP_SAVED path=#{oauth_out}"
else
  puts "OAUTH_APP_READY id_prefix=#{app.uid[0, 6]}"
end

puts "BOOTSTRAP_OK title=#{Setting.site_title} registrations_mode=#{Setting.registrations_mode}"
