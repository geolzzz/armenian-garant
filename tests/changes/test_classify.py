"""Step 18: rules that classify a changed unit before the model is asked."""

from scripts.changes.classify import rule_class


def test_spacing_quotes_and_lookalikes_are_technical():
    assert rule_class("«Սեփականության» իրավունքը ,", "\"սեփականության\"  իրավունքը,") == "technical"
    assert rule_class("uեփականության իրավունք", "սեփականության իրավունք") == "technical"


def test_renumbered_reference_is_technical():
    assert rule_class("սույն հոդվածի 2-րդ մասով սահմանված", "սույն հոդվածի 3-րդ մասով սահմանված") == "technical"


def test_editorial_note_is_technical():
    old = "ԱԱՀ-ի գումարները հաշվանցվում են:"
    new = "ԱԱՀ-ի գումարները հաշվանցվում են: (06.05.26 ՀՕ-234-Ն օրենքն ունի անցումային դրույթ)"
    assert rule_class(old, new) == "technical"


def test_new_repealed_and_real_changes():
    assert rule_class(None, "Նոր տեքստ") == "new"
    assert rule_class("Հին տեքստ", None) == "repealed"
    assert rule_class("Հին տեքստ, որը գործում էր", "(մասն ուժը կորցրել է 03.07.26 ՀՕ-405-Ն)") == "repealed"
    assert rule_class("տուժանքը 0,1 տոկոս", "տուժանքը 0,05 տոկոս") is None
    assert rule_class("30 օրվա ընթացքում", "15 օրվա ընթացքում") is None
