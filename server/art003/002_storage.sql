-- Asset bytes are public artwork, not observations. No public write policy.
-- Content-addressed version folders are immutable to the client.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('aero-art003','aero-art003',true,1572864,array['image/webp','image/png']);
