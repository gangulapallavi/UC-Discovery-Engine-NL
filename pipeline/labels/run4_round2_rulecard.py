# Run 4: the 20 round-2 test comments, re-read by Claude (claude-opus-5-5) with prompts/classify_v1.md v1.1 (shared rule card).
# The 20 were picked by scripts/select_golden_round2.py on the text only and locked first. These labels were written
# BEFORE the person labelled round 2, and without seeing any round-2 human answer.
from run1_helpers import L, dump
U="unknown"
L("E810A5BB6",U,"support","negative",U,"support_resolution","not customer friendly with respect to customer service and grievance handling","Says customer service and complaint handling are poor.")
L("EB5C56FFE",U,"service_delivery","positive",U,"convenience_value","very comfortable and convenient","Praises the service as easy and convenient.")
L("E82C5896E",U,"post_service","negative","completed_repeat","price_perception","regular costumer..but no discount","Regular customer unhappy that there is no discount. Discounts are outside the case; logged as a price comment only.")
L("EE55E9FCB",U,"booking","negative",U,"availability_cancellation","no booking slot available","No slot to book; calls the service poor.")
L("E727F8774",U,U,"positive",U,"convenience_value","Always rate very good by comparing nobroker","Rates UC well after comparing with NoBroker. Comparing is not using, so no alternative.")
L("E8369DCB7",U,"support","negative",U,"support_resolution","The customer service was very poor","Poor customer service, rude executive, no complaint handling.")
L("E6515A6FA",U,"booking","negative",U,"app_experience","the app goes blank the otp doesnt come","App goes blank and OTP does not arrive, again and again.")
L("ECE4219B4",U,"service_delivery","positive",U,"convenience_value","the staff is polite and quality of work is also great","Praises polite staff and good work.")
L("E21B5306E",U,"consideration","negative",U,"price_perception","Prices are on the higher side","Says prices are high. Words only; the 4-star rating is not used for mood.")
L("E27E387AC",U,"service_delivery","positive",U,"convenience_value","does a very good job","Praises the work and the professionals.")
L("E0B9CDCD3",U,"service_delivery","negative",U,"trust_inconsistency","the lady didnt knw her work,was rude n troublesome","Worker lacked skill and was rude.")
L("E8DDD2FBD","cleaning","post_service","negative","explicit_non_repeat","trust_inconsistency","switched to nobroker cleaning after a bad experience","Left UC for NoBroker cleaning after a bad experience; cites the products used.",alts=["competitor_app"])
L("EA10E4528","ac_appliance_repair","consideration","negative",U,"price_perception","repairs are expensive through this app","Says repairs cost a lot on the app.")
L("E33621D73",U,"service_completion","negative",U,"price_perception","charging extra towards platform fee and service charges","Unhappy about extra platform and visit fees.")
L("E839FC8F5",U,"booking","mixed",U,"availability_cancellation","good but unreliable since lot of last minute cancelation","Good service but many last-minute cancellations.")
L("E1722FBD7",U,"service_delivery","positive",U,"convenience_value","they have provided good services","Praises the service. Booked more than once is not clear (the cancellations were theirs), so unknown.")
L("EDB820323",U,"support","negative",U,"support_resolution","No human interaction in customer care","Customer care is only a bot; no human help.")
L("E146DFEC0",U,"service_delivery","negative",U,"trust_inconsistency","very bad service not delivered promise","Service was bad and not as promised.")
L("EA625FF95",U,"booking","negative",U,"availability_cancellation","Uninformed cancellation","Booking cancelled without telling them.")
L("ECEDD39B2",U,"consideration","negative",U,"price_perception","u r rates to high","Says rates are too high.")
dump("labels_run4.jsonl")
