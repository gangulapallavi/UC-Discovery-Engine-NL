# Run 3: YouTube comments copied by hand by the researcher (S09_YOUTUBE_MANUAL). Labels by Claude (claude-opus-5-5)
# following prompts/classify_v1.md. Quotes are from the original text; English translations are stored separately.
from run1_helpers import L, dump
C="cleaning"
L("E2C9C2FFB",C,"service_delivery","negative","unknown","choice_difficulty","He did not clean inside of cupboards","Deep-clean scope: cupboard insides and moving items were not done; scope unclear to the customer.",sec=["trust_inconsistency"],barriers=["unclear what is included"],exp=["inside of cupboards cleaned"])
L("E92CF1BD2",C,"consideration","neutral","unknown","choice_difficulty","usme chimney clean nhi karte h kya","Prospective customer unsure if kitchen cleaning includes the chimney or needs a separate booking (Hinglish).",sec=["price_perception"],unmet=["clear list of what a package includes"])
L("E6C3A9AF0",C,"consideration","neutral","unknown","price_perception","चार्जेस कितना है","Viewer asks the price; total cost not easy to find before booking (Hindi).",sec=["choice_difficulty"],unmet=["price known before booking"],conf="medium")
L("E835AD2FB",C,"consideration","neutral","unknown","price_perception","Paisa kitna laga apka full home cleaning ka","Viewer asks what full home cleaning cost (Hinglish).",sec=["choice_difficulty"],unmet=["price known before booking"],conf="medium")
L("EA3D452F1",C,"consideration","neutral","unknown","price_perception","please charge bataye","Viewer says the video is not useful without the price; price is a key missing fact (Hinglish).",sec=["choice_difficulty"],unmet=["price known before booking"])
L("E0C1ADE7E",C,"consideration","neutral","unknown","price_perception","2bhk room ka kitna hua","Viewer asks the 2BHK price.",sec=["choice_difficulty"],unmet=["price known before booking"],conf="medium")
L("EAF569A87",C,"service_delivery","negative","unknown","trust_inconsistency","camod sheat tod  diya","Bathroom cleaning broke the commode seat (Hinglish).",barriers=["damage during service"],emergent="property_damage")
L("E285BB2AF",C,"service_delivery","negative","unknown","trust_inconsistency","They used acid on marble","Wrong chemical used on marble.",barriers=["damage during service","wrong material handling"],emergent="property_damage")
L("E68B246E3",C,"consideration","neutral","unknown","choice_difficulty","does they clean toilets western toilets from inside too","Prospective customer unsure what bathroom cleaning covers.",unmet=["clear list of what a package includes"])
L("E026DE5C3",C,"service_delivery","negative","unknown","trust_inconsistency","shi se deep Cleaning nhi hua ha","Commenter says the deep clean was not done properly and advises a refund (Hinglish). Account looks like a service business, so treat with care.",sec=["support_resolution"],conf="low",review=True)
L("ED03DDD02","unknown","post_service","negative","intent_not_to_return","trust_inconsistency","Never call urban clap for any service","Strong advice never to use UC; no reason given.",conf="medium")
L("E0B49DE77",C,"service_delivery","negative","unknown","trust_inconsistency","Sofa DAMAGED After Cleaning?","Video title by a customer reporting sofa damage after cleaning.",barriers=["damage during service"],emergent="property_damage",conf="medium")
dump("labels_run3.jsonl")
