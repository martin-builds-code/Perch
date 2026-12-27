-- Keep the rejected ART-002 objects at their original paths, behind the bridge.
update storage.buckets set public=false where id='aero-art003';
