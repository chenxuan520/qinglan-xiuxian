-- 用户要求新位置沿用现有启用投放；只在旧四位配置首次升级时执行。
-- 重复发布不重开已被管理员关闭的位置，不改素材、链接或任一端权重。
SELECT revision, campaigns, settings FROM ad_config WHERE id = 1;

UPDATE ad_config
SET campaigns = (
  SELECT json_group_array(json(
    CASE WHEN json_extract(campaign.value, '$.enabled') = 1
      AND (
        COALESCE(json_extract(campaign.value, '$.desktopWeight'), json_extract(campaign.value, '$.weight'), 1) > 0
        OR COALESCE(json_extract(campaign.value, '$.mobileWeight'), json_extract(campaign.value, '$.weight'), 1) > 0
      )
      AND NOT EXISTS (
        SELECT 1 FROM json_each(campaign.value, '$.placements') WHERE value = 'strong-ai'
      )
    THEN json_insert(campaign.value, '$.placements[#]', 'strong-ai')
    ELSE campaign.value END
  )) FROM json_each(ad_config.campaigns) AS campaign
),
settings = json_set(settings, '$.adsense.placements."strong-ai"', 'qinglan-strong-ai'),
revision = revision + 1,
updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 1 AND json_type(settings, '$.adsense.placements."strong-ai"') IS NULL;

SELECT revision, campaigns, settings FROM ad_config WHERE id = 1;
