/* src/js/mesures.js */
/* ================= Onglet « Geod'air » : concentrations de fond krigées à partir des mesures horaires aux stations =================
   Stations retenues : urbaines de fond, périurbaines de fond, rurales. Les stations ne sont pas dessinées.
   Source : fichiers « temps réel » du LCSQA (data.gouv.fr), qui alimentent Geod'air ; coordonnées dans le fichier, sinon dans le référentiel STATIONS_REF. */
var E2_DIR = "lcsqa/concentrations-de-polluants-atmospheriques-reglementes/temps-reel/";
// Copie horaire des fichiers temps réel du LCSQA, faite par une tâche GitHub Actions du dépôt Quel Air (branche « donnees ») :
// raw.githubusercontent.com autorise la lecture depuis n'importe quelle page, ce que files.data.gouv.fr ne fait pas.
var E2_COPIE = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/lcsqa/";
var E2_BASES = ["https://files.data.gouv.fr/ineris/"+E2_DIR,"https://object.infra.data.gouv.fr/ineris-prod/"+E2_DIR,"https://files.data.gouv.fr/"+E2_DIR];
var POLMAP = {"NO2":0,"O3":1,"PM10":2,"PM2.5":3,"PM25":3,"SO2":4};
// Référentiel des stations (export « station/export » de Geod'air du 16/11/2026, 512 sites) : coordonnées de secours
// pour les fichiers de mesures qui n'en contiennent pas, comme les fichiers temps réel du LCSQA.
var STATIONS_REF = {"FR01011":[6.18083,49.11944],"FR01012":[6.22334,49.11028],"FR01014":[6.05834,48.915],"FR01016":[6.09361,48.88639],"FR01018":[6.12277,49.1075],"FR01020":[6.15694,49.35834],"FR01021":[6.20139,49.39444],"FR01059":[6.08207,49.3374],"FR01061":[6.1147,49.3331],"FR01064":[6.18122,49.12508],"FR01065":[5.38746,49.16778],"FR02001":[5.17194,43.48623],"FR02004":[5.04273,43.41666],"FR02006":[5.02339,43.35898],"FR02008":[4.98192,43.40195],"FR02011":[4.94512,43.43786],"FR02013":[4.93457,43.45893],"FR02020":[5.22005,43.5108],"FR02021":[5.1177,43.33125],"FR02022":[4.62921,43.67511],"FR02028":[5.02687,43.38656],"FR02041":[5.1011,43.639],"FR02043":[5.22228,43.41653],"FR03006":[5.39736,43.27645],"FR03014":[5.36012,43.34805],"FR03021":[5.44816,43.52408],"FR03027":[5.72736,43.3352],"FR03029":[5.44091,43.53028],"FR03030":[5.46667,43.45358],"FR03037":[5.51138,43.28334],"FR03043":[5.39472,43.30529],"FR03044":[5.37996,43.31818],"FR03048":[5.46123,43.55578],"FR03064":[6.01151,43.1359],"FR03068":[5.9216,43.12682],"FR03070":[6.76839,43.43787],"FR03071":[5.92418,43.13111],"FR03080":[4.80434,43.94967],"FR03084":[4.85673,43.96014],"FR03086":[5.36204,43.88012],"FR03088":[5.06741,44.06035],"FR03091":[4.82688,43.9314],"FR04002":[2.29435,48.93032],"FR04004":[2.34667,48.89167],"FR04012":[2.3275,48.82778],"FR04014":[2.3939,48.83722],"FR04017":[2.27806,48.88139],"FR04018":[2.3847,48.9039],"FR04023":[2.04306,49.04639],"FR04024":[2.44472,48.99083],"FR04029":[2.13056,48.79917],"FR04031":[2.31123,48.86877],"FR04034":[2.37579,48.7759],"FR04037":[2.36028,48.82861],"FR04038":[1.88333,48.58194],"FR04048":[2.34389,49.10028],"FR04049":[2.16556,48.67944],"FR04051":[2.22361,48.95139],"FR04055":[2.34462,48.86212],"FR04058":[2.35667,48.92528],"FR04059":[2.36167,48.93722],"FR04060":[2.2933,48.8572],"FR04063":[1.7033,48.9964],"FR04066":[2.23694,48.36417],"FR04069":[2.66139,48.54139],"FR04071":[2.33528,48.85639],"FR04098":[2.63528,48.84028],"FR04099":[2.48444,48.84056],"FR04100":[2.50722,48.88195],"FR04101":[2.5175,48.81639],"FR04118":[2.3325,48.87027],"FR04122":[2.65361,48.52806],"FR04131":[2.33028,48.87333],"FR04141":[2.36056,48.85278],"FR04142":[2.75028,49.02806],"FR04149":[2.4572,48.7067],"FR04150":[2.24056,48.89139],"FR04156":[2.4525,48.9025],"FR04158":[1.86638,49.06309],"FR04173":[3.08416,48.8059],"FR04179":[2.26989,48.83039],"FR04180":[2.26872,48.64093],"FR04181":[1.83053,48.63373],"FR04319":[2.57528,48.95555],"FR04323":[2.42917,48.62722],"FR04324":[3.05833,48.76167],"FR04328":[2.6453,48.3547],"FR04329":[2.41278,48.83861],"FR05037":[0.17573,49.50391],"FR05040":[0.2437,49.41511],"FR05056":[0.52616,49.47372],"FR05069":[0.45176,49.48768],"FR05070":[0.20169,49.505],"FR05074":[0.1007,49.48963],"FR05080":[0.26687,49.50362],"FR05081":[0.41159,49.50404],"FR05082":[0.10925,49.348],"FR05083":[0.23249,49.50273],"FR05084":[0.57185,49.49333],"FR05085":[0.53904,49.51215],"FR05087":[0.7587,49.49842],"FR05089":[0.1109,49.50019],"FR05090":[0.10064,49.51469],"FR05500":[0.2296,49.4989],"FR05501":[0.2531,49.4975],"FR05502":[0.531,49.4675],"FR05503":[0.57461,49.4811],"FR06001":[3.50804,50.35853],"FR06003":[3.06586,50.37822],"FR06006":[3.52273,50.36425],"FR06011":[3.39593,50.32276],"FR06133":[3.85003,50.09225],"FR07004":[3.11383,45.79728],"FR07022":[3.60067,46.65267],"FR07028":[2.82981,45.92933],"FR07031":[3.27736,45.10472],"FR07051":[3.155,45.769],"FR07052":[2.44108,44.92008],"FR07053":[3.11159,45.78043],"FR07054":[3.887,45.039],"FR07056":[4.22601,44.98377],"FR07057":[3.34064,46.56197],"FR07058":[2.59395,46.34072],"FR07059":[3.42569,46.13043],"FR07060":[3.04611,45.76411],"FR07061":[3.12225,45.89674],"FR08003":[3.86626,43.6113],"FR08016":[3.88681,43.5915],"FR08017":[3.9118,43.5705],"FR08018":[3.80021,43.6926],"FR08020":[4.08838,43.6758],"FR08022":[3.50484,43.2875],"FR08023":[3.18878,43.4068],"FR08209":[4.67958,43.9426],"FR08614":[4.3744,43.8344],"FR08617":[4.26581,43.9254],"FR08712":[2.83988,42.7198],"FR08714":[2.90053,42.6955],"FR09003":[-1.15368,46.16265],"FR09008":[-1.11709,46.13513],"FR09015":[0.35846,46.58696],"FR09103":[0.16716,45.64743],"FR09106":[0.16239,45.65146],"FR09203":[-1.21123,46.16163],"FR09302":[-0.39591,46.14323],"FR09303":[-0.48286,46.32003],"FR09304":[-0.13563,46.8238],"FR09305":[-0.47188,46.33388],"FR09403":[0.34039,46.59123],"FR09404":[0.34558,46.584],"FR10004":[2.42004,51.04858],"FR10012":[2.25099,51.01943],"FR10016":[1.84308,50.94729],"FR10017":[2.33236,51.03276],"FR10025":[1.76917,50.94989],"FR10029":[2.36627,50.99594],"FR10030":[1.60591,50.71703],"FR10032":[1.57657,50.69435],"FR10034":[2.30215,51.02446],"FR10041":[2.25978,50.74823],"FR10132":[1.99145,50.61048],"FR11026":[3.12568,50.77548],"FR11034":[3.18066,50.70654],"FR11038":[3.17361,50.73333],"FR11114":[3.04946,50.59774],"FR12004":[1.41806,43.57569],"FR12015":[0.74361,43.09361],"FR12016":[0.71955,43.10616],"FR12020":[0.17907,43.6287],"FR12021":[1.43853,43.62361],"FR12026":[2.1459,43.92777],"FR12029":[0.84562,43.88393],"FR12030":[1.444,43.58734],"FR12031":[1.82194,43.44139],"FR12039":[1.39326,43.56158],"FR12040":[1.40396,43.55638],"FR12041":[1.57147,43.45731],"FR12042":[-0.0405,43.09625],"FR12044":[1.37572,43.63348],"FR12047":[1.59547,43.80314],"FR12050":[2.22617,44.56054],"FR12052":[0.06234,43.2303],"FR12053":[2.23015,43.6105],"FR12054":[1.46824,43.64394],"FR12085":[1.4152,43.61039],"FR12095":[2.5707,44.35699],"FR14008":[4.63,49.90778],"FR14010":[4.05111,49.28222],"FR14011":[4.02306,49.25073],"FR14012":[4.02056,49.22417],"FR14022":[4.36,48.96222],"FR14028":[3.95591,49.0461],"FR14031":[4.07694,48.30167],"FR14032":[4.11722,48.29917],"FR14033":[4.05028,48.295],"FR14042":[4.96611,48.64584],"FR14048":[5.7491,47.9542],"FR14051":[4.71917,49.74528],"FR14801":[4.05694,49.23361],"FR15013":[5.72865,45.07954],"FR15018":[5.58942,45.36018],"FR15031":[6.4694,44.997],"FR15038":[5.7531,45.1828],"FR15043":[5.7356,45.1619],"FR15045":[5.6767,45.0578],"FR15046":[5.72063,45.18069],"FR15048":[5.8822,45.2797],"FR15053":[5.74523,45.15467],"FR16017":[8.15846,48.91936],"FR16029":[7.78163,48.61036],"FR16031":[7.31417,48.85731],"FR16034":[7.74498,48.59043],"FR16041":[7.68782,48.5157],"FR16054":[7.35056,48.07444],"FR16060":[7.56818,47.59491],"FR16064":[7.33314,48.06541],"FR16065":[7.3416,47.72311],"FR16066":[7.30907,47.73741],"FR16067":[7.12284,47.80221],"FR16069":[7.32136,47.74768],"FR16215":[7.72972,48.58806],"FR16302":[7.1298,48.49299],"FR18035":[2.23981,49.86889],"FR18039":[1.61083,50.12945],"FR18042":[3.284,49.85133],"FR18043":[2.4744,49.25955],"FR18053":[2.3046,49.90167],"FR18057":[3.26082,49.17493],"FR18058":[1.96326,49.61563],"FR18079":[2.2825,49.87722],"FR18080":[3.28144,49.84282],"FR18089":[2.08429,49.43593],"FR19002":[-1.66586,48.10861],"FR19007":[-1.67984,48.10751],"FR19012":[-4.4866,48.38618],"FR19016":[-4.56806,48.35944],"FR19018":[-1.83458,48.08288],"FR19019":[-1.68606,48.12659],"FR19020":[-2.94363,48.26196],"FR19032":[-3.39501,47.7425],"FR19033":[-2.76399,47.64892],"FR19037":[-3.36938,47.75895],"FR19039":[-1.67309,48.11521],"FR19053":[-4.09766,47.98661],"FR19082":[-2.00268,48.65306],"FR20013":[4.81816,45.72002],"FR20017":[4.82979,45.73529],"FR20029":[4.8459,45.6639],"FR20037":[4.8022,45.6019],"FR20046":[4.9247,45.7789],"FR20047":[4.95396,45.82322],"FR20048":[5.0722,45.7533],"FR20049":[4.46571,45.96141],"FR20060":[4.8836,45.7036],"FR20062":[4.85421,45.75773],"FR20069":[4.89857,45.77482],"FR20070":[4.84439,45.74969],"FR20077":[4.71557,45.99011],"FR21001":[-0.39111,49.19222],"FR21019":[-0.35278,49.15167],"FR21031":[0.11083,48.44555],"FR21038":[-1.62436,49.64225],"FR21039":[-1.62472,49.63389],"FR21040":[-1.08472,49.11639],"FR21041":[-0.24707,49.27833],"FR21042":[-0.36962,49.15562],"FR21050":[-0.45833,48.645],"FR22009":[6.71689,49.16573],"FR22054":[6.91087,49.18742],"FR23001":[-2.08143,47.32426],"FR23003":[-2.03924,47.3227],"FR23068":[-1.93652,47.24735],"FR23069":[-1.95359,47.36021],"FR23070":[-1.78308,47.28313],"FR23075":[-2.19041,47.31565],"FR23078":[-0.88358,47.05583],"FR23110":[-2.25015,47.26411],"FR23120":[-0.55593,47.4685],"FR23123":[-0.76813,48.0693],"FR23124":[-0.74338,46.65662],"FR23149":[-2.03245,47.28616],"FR23150":[-0.5501,47.44734],"FR23152":[-1.43686,46.66065],"FR23157":[-1.69027,47.14609],"FR23163":[0.1519,47.92192],"FR23174":[0.19605,47.98895],"FR23175":[-0.61001,47.43012],"FR23177":[-0.44476,47.78833],"FR23178":[-2.06688,47.31889],"FR23181":[-2.22317,47.27313],"FR23182":[0.22136,47.97114],"FR23188":[-1.53743,47.22219],"FR23230":[-2.33202,47.25304],"FR23238":[-1.58169,47.19416],"FR23239":[-1.5915,47.18594],"FR23242":[-0.55469,47.46699],"FR23249":[-2.12734,47.32113],"FR23251":[-1.56481,47.23356],"FR23252":[-0.76699,48.07104],"FR23262":[-2.07429,47.31714],"FR24007":[7.09315,43.5988],"FR24009":[7.00592,43.55839],"FR24011":[7.21117,43.68519],"FR24014":[6.98898,44.09469],"FR24021":[7.37328,43.78658],"FR24033":[6.07301,44.55519],"FR24035":[7.24207,43.68929],"FR24036":[7.28626,43.70208],"FR24038":[6.06724,44.54865],"FR24039":[5.71181,43.93348],"FR24040":[7.04828,43.79191],"FR25035":[1.00785,49.35822],"FR25036":[1.09379,49.44236],"FR25039":[1.14832,49.02134],"FR25040":[1.15515,49.40619],"FR25043":[1.09904,49.4005],"FR25048":[1.05802,49.42815],"FR25049":[1.21437,49.30487],"FR25050":[1.34508,49.78122],"FR25051":[1.07397,49.91801],"FR25053":[1.09884,49.4367],"FR25055":[1.04789,49.92049],"FR25501":[1.2843,49.6713],"FR26005":[5.06588,47.30737],"FR26012":[4.09948,47.27476],"FR26014":[5.04106,47.32574],"FR26016":[3.2773,48.20044],"FR26017":[3.17109,46.99683],"FR26019":[3.57619,47.80058],"FR26094":[5.07071,47.35137],"FR27002":[4.80515,45.36782],"FR27003":[4.76653,45.45452],"FR27005":[4.7707,45.32185],"FR27007":[5.27087,45.60822],"FR27010":[5.18108,45.4609],"FR27011":[4.80748,45.34408],"FR28010":[2.9,50.44914],"FR28022":[2.80737,50.30886],"FR28028":[2.63569,50.53538],"FR28033":[2.66642,50.48972],"FR28034":[2.47334,50.62587],"FR29424":[4.39542,45.42009],"FR29426":[4.515,45.47533],"FR29439":[4.42967,45.48178],"FR29441":[4.38876,45.44798],"FR30019":[6.45282,48.17265],"FR30021":[6.19492,48.6215],"FR30026":[6.4839,48.58482],"FR30027":[6.12958,48.56544],"FR30028":[7.01111,48.05112],"FR30030":[6.10767,48.61491],"FR30032":[6.96528,48.69472],"FR30033":[5.78556,49.06583],"FR30034":[6.19043,48.68817],"FR30036":[6.15419,48.69708],"FR30037":[6.13602,48.65694],"FR31001":[-0.58037,44.86121],"FR31002":[-0.5894,44.80046],"FR31007":[-0.51584,44.9003],"FR31010":[-0.53394,45.01478],"FR31013":[-0.39154,43.3108],"FR31016":[-1.48916,43.47982],"FR31017":[-1.52875,43.49404],"FR31020":[-0.61773,43.41123],"FR31021":[-0.53821,43.37628],"FR31022":[-0.67315,43.40986],"FR31023":[-0.69504,43.43646],"FR31024":[-0.61028,43.37719],"FR31026":[-0.81203,43.83888],"FR31033":[0.72718,45.18982],"FR31039":[-0.35212,43.31109],"FR31040":[0.14269,44.50878],"FR31043":[-1.55388,43.47024],"FR31045":[-0.59852,44.83382],"FR31055":[-0.50703,43.88897],"FR31057":[-0.50698,44.84341],"FR31067":[-0.65918,44.85717],"FR31069":[-1.4935,43.53058],"FR32001":[4.84732,46.78231],"FR32002":[4.83508,46.82106],"FR32005":[4.36689,46.67878],"FR32006":[4.83999,46.31617],"FR33101":[5.92833,45.56472],"FR33102":[5.91861,45.59667],"FR33105":[5.93299,45.56943],"FR33113":[6.48033,45.20936],"FR33120":[6.87,45.9225],"FR33121":[6.38972,45.675],"FR33122":[6.47111,45.53583],"FR33201":[6.11833,45.89528],"FR33203":[6.11825,45.9097],"FR33211":[6.24056,46.19583],"FR33212":[6.21453,46.19364],"FR33220":[6.71361,45.92361],"FR33232":[6.84583,45.90722],"FR33302":[5.82083,46.07222],"FR33305":[5.22639,46.21167],"FR34013":[1.90114,47.90708],"FR34017":[2.00928,47.95897],"FR34024":[0.65378,47.34414],"FR34025":[0.68294,47.41908],"FR34026":[0.71733,47.46925],"FR34028":[0.70486,47.39464],"FR34029":[1.94467,47.83775],"FR34030":[2.40718,47.07504],"FR34032":[2.40533,47.08278],"FR34038":[2.61007,46.81469],"FR34041":[1.51014,48.44442],"FR34043":[1.95561,48.39114],"FR34046":[1.35847,48.72969],"FR34047":[1.23364,48.76089],"FR34048":[1.49247,48.44916],"FR34051":[1.69314,46.79828],"FR34054":[1.40969,47.17017],"FR34056":[1.77194,46.86453],"FR34061":[1.30267,47.59426],"FR34063":[1.32653,47.58654],"FR34064":[2.74011,48.00694],"FR34066":[2.72618,48.00145],"FR34067":[1.87343,47.9103],"FR34108":[2.04403,48.16606],"FR35002":[0.89843,45.88485],"FR35004":[1.53726,45.15874],"FR35006":[1.76275,45.26266],"FR35007":[1.30792,45.87331],"FR35010":[1.25477,45.82997],"FR35012":[2.06233,45.80509],"FR35019":[0.82395,45.87583],"FR35027":[1.25969,45.8422],"FR35031":[1.86958,46.17433],"FR36001":[4.87629,44.87024],"FR36002":[4.89348,44.93351],"FR36007":[4.67359,44.67594],"FR36019":[5.0443,45.0425],"FR36021":[5.27897,44.56944],"FR36032":[4.89013,44.9492],"FR37001":[-61.59172,16.25731],"FR37006":[-61.5341,16.23674],"FR37010":[-61.7272,15.99435],"FR37040":[-61.53713,16.25408],"FR37041":[-61.4281,16.4545],"FR37095":[-63.07667,18.06667],"FR38001":[55.46912,-20.88981],"FR38002":[55.46836,-20.90329],"FR38009":[55.61892,-20.91055],"FR38011":[55.45888,-21.33442],"FR38014":[55.47405,-21.31278],"FR38016":[55.57994,-21.20286],"FR38017":[55.62791,-21.29429],"FR38018":[55.31383,-20.94981],"FR38020":[55.26676,-21.02212],"FR38021":[55.22671,-21.04457],"FR38022":[55.27468,-21.01096],"FR38023":[55.47864,-21.33164],"FR38024":[55.30251,-21.22305],"FR38028":[55.71249,-21.04733],"FR38091":[55.33258,-20.92869],"FR38098":[55.40306,-21.27707],"FR39003":[-61.04121,14.6035],"FR39008":[-61.10079,14.61639],"FR39009":[-61.00259,14.61065],"FR39010":[-61.06349,14.61384],"FR39011":[-61.05308,14.61411],"FR39014":[-60.92742,14.46887],"FR39015":[-61.06978,14.60744],"FR39016":[-60.93906,14.67802],"FR39017":[-61.08533,14.60147],"FR39109":[-61.16336,14.67108],"FR40006":[-52.64649,5.16425],"FR40007":[-52.3238,4.84816],"FR40008":[-52.32093,4.93785],"FR40009":[-52.32194,4.92083],"FR40010":[-52.56379,5.0346],"FR40014":[-52.48045,5.01711],"FR40015":[-52.47276,5.01304],"FR41001":[8.73569,41.92469],"FR41002":[9.44642,42.69792],"FR41004":[9.47597,42.53583],"FR41017":[9.43464,42.67133],"FR41024":[9.19003,42.23603],"FR41060":[9.44639,42.70283],"FR41063":[8.79616,41.94769],"FR41073":[8.73936,41.92997],"FR42010":[7.76783,48.57281],"FR42011":[7.78641,48.81835],"FR42023":[7.10657,47.81074],"FR43001":[45.22321,-12.77294],"FR43002":[45.22024,-12.77819],"FR43099":[45.2262,-12.76117],"FR47131":[6.51029,45.5006],"FR47157":[6.13885,45.94453],"FR50060":[1.37531,44.01286],"FR50064":[1.44282,43.61065],"FR50224":[2.88848,42.69587],"FR50225":[3.82787,43.61161],"FR50227":[3.89572,43.60883],"FR50232":[4.37792,43.8291],"FR82001":[6.02361,47.23597],"FR82005":[6.07647,47.23461],"FR82006":[6.01542,47.2474],"FR82010":[6.794,47.51031],"FR82012":[6.86836,47.53819],"FR82020":[6.85928,47.64067],"FR82021":[6.85894,47.63076],"FR82030":[6.82586,47.29464],"FR82040":[5.49639,47.09672],"FR82041":[5.40094,47.0426],"FR82042":[5.41506,47.06563],"FR82043":[5.55621,47.14723],"FR82050":[5.55662,46.67132],"FR82060":[6.15764,47.62002],"FR82070":[6.35972,47.35129]};
function coordDe(code){ return GEO.coords[code] || STATIONS_REF[code] || null; }
var GEO = {coords:{},ncoords:0,meas:null,hours:[],counts:{},sim:false,origine:"",version:0,models:{},stations:null,key:"",grid:null};
var REJEU = {busy:false, sauve:null, arome:null, prev:null};                  // journée passée rejouée (GEO.rejeu = {jour, nst, n, vent} pendant le rejeu)
function norm(v){ return String(v==null?"":v).toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g,""); }

/* ---------- Lecture des fichiers ---------- */
// Fichier de mesures (export « moyenne horaire » de l'API Geod'air, ou fichier temps réel du LCSQA) :
// une ligne par station, polluant et heure ; séparateur point-virgule ; champs éventuellement entre guillemets.
// Seules les lignes d'influence « fond » sont retenues. fusion = true : ajoute aux mesures déjà lues (un fichier par polluant).
/* Heures des fichiers du LCSQA (confirmé par le LCSQA le 18/11/2026) : temps universel en métropole, heure locale dans les DROM
   (sans heure d'été). Toutes les heures sont converties à la lecture en heure de Paris, clé « AAAA/MM/JJ HH ». */
var FMT_PARIS = new Intl.DateTimeFormat("fr-CA",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}), CLES_PARIS = new Map();
function decalageOrg(org){
  var o = String(org||"").toUpperCase();
  return /MADININAIR|GWAD/.test(o) ? -4 : /GUYANE/.test(o) ? -3 : /R[EÉ]UNION/.test(o) ? 4 : /MAYOTTE|HAWA/.test(o) ? 3 : 0;
}
function cleParis(deb,dec){
  var k = deb.slice(0,13)+"|"+dec, c = CLES_PARIS.get(k); if(c) return c;
  var m = /^(\d{4})[\/-](\d{2})[\/-](\d{2})[ T](\d{2})/.exec(deb); if(!m) return deb.slice(0,13);
  var t = Date.UTC(+m[1],+m[2]-1,+m[3],+m[4])-dec*36e5, pa = {};
  FMT_PARIS.formatToParts(new Date(t)).forEach(function(x){ pa[x.type] = x.value; });
  c = pa.year+"/"+pa.month+"/"+pa.day+" "+pa.hour; CLES_PARIS.set(k,c); return c;
}
function parseE2(text,fusion,garder){                                         // garder(hk) : filtre facultatif sur l'heure de Paris
  var lines = text.split(/\r?\n/), head = lines[0].replace(/^﻿/,"").split(";").map(function(c){ return norm(c.replace(/"/g,"")); });
  function col(test){ for(var i=0;i<head.length;i++) if(test(head[i])) return i; return -1; }
  var iDeb = col(function(c){ return /^datede.*but$/.test(c); }), iCode = col(function(c){ return c==="codesite"; }),
      iNom = col(function(c){ return c==="nomsite"; }), iPol = col(function(c){ return c==="polluant"; }),
      iVal = col(function(c){ return c==="valeur"; }), iOk = col(function(c){ return c.indexOf("validit")===0; }),
      iOrg = col(function(c){ return c==="organisme"; }), iImp = col(function(c){ return c.indexOf("implantation")>=0; }),
      iInf = col(function(c){ return c.indexOf("influence")>=0; }), iLat = col(function(c){ return c==="latitude"; }), iLon = col(function(c){ return c==="longitude"; });
  if(iDeb<0||iCode<0||iPol<0||iVal<0) throw new Error("colonnes attendues absentes");
  function cell(c,i){ return i>=0 && c[i]!=null ? String(c[i]).replace(/"/g,"").trim() : ""; }
  var meas = fusion && GEO.meas ? GEO.meas : {}, hours = fusion && GEO.meas ? GEO.counts : {}, exclus = fusion && GEO.exclus ? GEO.exclus : {}, traf = fusion && GEO.traf ? GEO.traf : {}, n = 0, nc = 0;
  for(var k=1;k<lines.length;k++){
    if(!lines[k]) continue;
    var c = lines[k].split(";"), p = POLMAP[cell(c,iPol).toUpperCase()];
    if(p==null) continue;
    var code = cell(c,iCode), horsFond = iInf>=0 && !estFond(cell(c,iImp),cell(c,iInf));
    if(horsFond) exclus[code] = 1;                                           // trafic, industrielle : écartée du krigeage
    var v = parseFloat(cell(c,iVal).replace(",","."));
    if(!isFinite(v)) continue;
    if(iOk>=0 && !(parseFloat(cell(c,iOk))>0)) continue;                    // mesures invalides ou manquantes écartées
    var hk = cleParis(cell(c,iDeb),decalageOrg(cell(c,iOrg)));        // heure de Paris
    if(garder && !garder(hk)) continue;
    if(horsFond){                                                            // stations trafic urbaines : gardées à part, pour le calage de l'effet routier
      if(norm(cell(c,iInf)).indexOf("trafic")>=0 && norm(cell(c,iImp)).indexOf("urbain")>=0){
        var tla = iLat>=0 ? parseFloat(cell(c,iLat)) : NaN, tlo = iLon>=0 ? parseFloat(cell(c,iLon)) : NaN;
        if(!(isFinite(tla) && isFinite(tlo))){ var cr = coordDe(code); if(cr){ tlo = cr[0]; tla = cr[1]; } }
        if(isFinite(tla) && isFinite(tlo)){ var ts = traf[code] || (traf[code] = {nom:cell(c,iNom)||code,lon:tlo,lat:tla,h:{}}); (ts.h[hk] || (ts.h[hk] = [null,null,null,null,null]))[p] = Math.max(0,v); }
      }
      continue;
    }
    var st = meas[code] || (meas[code] = {nom:cell(c,iNom)||code,org:cell(c,iOrg),impl:cell(c,iImp),infl:cell(c,iInf),h:{}});
    (st.h[hk] || (st.h[hk] = [null,null,null,null,null]))[p] = Math.max(0,v);
    hours[hk] = (hours[hk]||0)+1; n++;
    if(iLat>=0 && iLon>=0){ var la = parseFloat(cell(c,iLat)), lo = parseFloat(cell(c,iLon)); if(isFinite(la) && isFinite(lo)){ if(!GEO.coords[code]) nc++; GEO.coords[code] = [lo,la]; } }
  }
  if(!n) throw new Error("aucune mesure de fond exploitable");
  GEO.meas = meas; GEO.hours = Object.keys(hours).sort(); GEO.counts = hours; GEO.exclus = exclus; GEO.traf = traf; GEO.sim = false; GEO.nuit = null;
  if(nc) GEO.ncoords = Object.keys(GEO.coords).length;
  geoReset(); return n;
}
/* Nuit : entre 0 h et l'arrivée des premières mesures du jour en métropole (délai du LCSQA), le fichier du jour ne contient au mieux que l'outre-mer.
   La page garde alors les mesures de la soirée de la veille, d'où partent les prévisions, et montre le jour en cours en heures prévues (GEO.nuit). */
var NUIT = {MIN:100, H0:18};                                                     // stations de fond de métropole à une même heure pour ouvrir le jour ; première heure de la veille gardée
function metroHeures(meas,jour){                                                 // stations de fond de métropole ayant une mesure, par heure du jour donné (AAAA/MM/JJ)
  var n = {};
  Object.keys(meas||{}).forEach(function(c){ var s = meas[c]; if(decalageOrg(s.org)) return; Object.keys(s.h).forEach(function(h){ if(h.slice(0,10)===jour) n[h] = (n[h]||0)+1; }); });
  return n;
}
function maxVal(o){ var m = 0; Object.keys(o).forEach(function(k){ if(o[k]>m) m = o[k]; }); return m; }
// Coordonnées : tableau quelconque contenant un code station (FRxxxxx), une latitude et une longitude
function parseCoordRows(rows){
  var n = 0;
  for(var h=0;h<Math.min(rows.length,15);h++){
    var r = rows[h] || [], la = -1, lo = -1;
    for(var i=0;i<r.length;i++){ var c = norm(r[i]); if(la<0 && /^lat/.test(c)) la = i; if(lo<0 && /^lon/.test(c)) lo = i; }
    if(la<0||lo<0) continue;
    for(var k=h+1;k<rows.length;k++){
      var row = rows[k] || [], code = null;
      for(var j=0;j<row.length && !code;j++){ var m = /^(FR\d{5})$/.exec(String(row[j]==null?"":row[j]).trim()); if(m) code = m[1]; }
      var lat = parseFloat(String(row[la]).replace(",",".")), lon = parseFloat(String(row[lo]).replace(",","."));
      if(code && isFinite(lat) && isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180 && (lat||lon)){ GEO.coords[code] = [lon,lat]; n++; }
    }
    break;
  }
  return n;
}
function parseWorkbook(buf){
  if(typeof XLSX==="undefined") throw new Error("les fichiers Excel ne sont plus lus ; exportez en CSV");
  var wb = XLSX.read(buf,{type:"array"}), n = 0;
  wb.SheetNames.forEach(function(name){ n += parseCoordRows(XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,raw:true,defval:""})); });
  return n;
}
function saveCoords(){
  GEO.ncoords = Object.keys(GEO.coords).length; geoReset();
  try{ localStorage.setItem("iatmo-stations-v1",JSON.stringify(GEO.coords)); }catch(e){}
}
/* Lecture des mesures horaires sur data.gouv.fr (fichiers « temps réel » du LCSQA, actualisés toutes les heures).
   1. Liste du dossier de l'année, si le navigateur peut la lire : on y prend les fichiers .csv datés du jour, sinon de la veille.
   2. À défaut, noms attendus FR_E2_AAAA-MM-JJ.csv. Chaque échec est noté, pour savoir s'il vient du nom ou du navigateur. */
function lcsqaLire(silencieux){
  if(GEO.busy || GEO.rejeu) return Promise.resolve(false);                       // pas pendant le rejeu d'une journée passée
  GEO.busy = true; if(!silencieux) geoInfo("Lecture des mesures horaires sur data.gouv.fr…");
  var journal = [], an = parisDate(0).slice(0,4), jours = [parisDate(0),parisDate(-1)];
  function court(u){ return u.indexOf(E2_COPIE)===0 ? "copie GitHub, "+u.slice(E2_COPIE.length) : u.replace(/^https:\/\//,"").replace(/\/lcsqa\/concentrations-de-polluants-atmospheriques-reglementes\/temps-reel/,"/…"); }
  var textes = {};                                                         // fichiers de la copie déjà lus à ce passage
  function lire(u){
    if(textes[u]!=null) return Promise.resolve(textes[u]);
    var ctl = new AbortController(), t = setTimeout(function(){ ctl.abort(); },45000);
    return fetchPre(u,{cache:"no-store",signal:ctl.signal}).then(function(r){ clearTimeout(t);
      if(!r.ok){ journal.push(court(u)+" : code "+r.status); throw 0; } return r.text().then(function(x){ if(u.indexOf(E2_COPIE)===0) textes[u] = x; return x; }); },
      function(){ clearTimeout(t); journal.push(court(u)+" : refusé par le navigateur ou injoignable"); throw 0; });
  }
  var copie = null, luDu = "";                                             // état de la copie GitHub : {maj, fichiers:{date: nom}} ; fichier lu
  var jourParis = function(hk){ return hk.slice(0,10)===jours[0].replace(/-/g,"/"); };
  // 0 h de Paris = 23 h TU de la veille : cette heure est dans le fichier de la veille, lu ensuite et limité au jour de Paris
  // (sans lui, le curseur et l'animation commençaient à 1 h). Facultatif : son absence ne bloque rien.
  function veille(){
    var d = jours[1], c = copie && copie.compacts && copie.compacts[d], n = copie && copie.fichiers && copie.fichiers[d],
        us = luDu.indexOf(E2_COPIE)===0 ? [c,n].filter(Boolean).map(function(x){ return E2_COPIE+x; }) : [E2_BASES[0]+an+"/FR_E2_"+d+".csv"];
    if(!luDu || luDu.indexOf(d)>=0 || !GEO.meas || !us.length) return Promise.resolve();
    return us.reduce(function(ch,u){ return ch.then(function(fait){ if(fait) return true;          // version allégée d'abord, fichier brut en secours
      return lire(u).then(function(txt){ try{ parseE2(txt,true,jourParis); }catch(e){} return true; }).catch(function(){ return false; }); }); },Promise.resolve(false));
  }
  // Premières mesures du jour pas encore publiées en métropole : mesures de la soirée de la veille (et celles du jour déjà arrivées outre-mer).
  // Échoue seulement si aucune mesure n'est lisible : la page montre alors les stations de démonstration.
  function nuit(){
    var auj = jours[0].replace(/-/g,"/"), hier = jours[1].replace(/-/g,"/"), nj = luDu ? maxVal(metroHeures(GEO.meas,auj)) : 0;
    if(nj>=NUIT.MIN) return Promise.resolve();
    var S = {meas:GEO.meas, hours:GEO.hours, counts:GEO.counts, exclus:GEO.exclus, traf:GEO.traf, sim:GEO.sim, nuit:GEO.nuit}, lus = 0;
    var garder = function(hk){ return hk.slice(0,10)===auj || (hk.slice(0,10)===hier && +hk.slice(11,13)>=NUIT.H0); };
    return [jours[1],jours[0]].reduce(function(ch,d){ return ch.then(function(){
      var us = [copie && copie.compacts && copie.compacts[d], copie && copie.fichiers && copie.fichiers[d]].filter(Boolean).map(function(x){ return E2_COPIE+x; });
      return us.reduce(function(c2,u){ return c2.then(function(fait){ if(fait) return true;
        return lire(u).then(function(txt){ parseE2(txt,lus>0,garder); lus++; return true; }).catch(function(){ return false; }); }); },Promise.resolve(false));
    }); },Promise.resolve()).then(function(){
      var nh = lus ? metroHeures(GEO.meas,hier) : {}, mx = maxVal(nh);
      if(mx<NUIT.MIN || mx<=nj){                                             // veille illisible ou moins fournie : on garde ce qui avait été lu
        Object.keys(S).forEach(function(k){ GEO[k] = S[k]; }); geoReset();
        if(!luDu) throw 0; return;
      }
      GEO.nuit = {jour:auj, fin:Object.keys(nh).filter(function(h){ return nh[h]>=0.4*mx; }).sort().pop()};
      GEO.copieMaj = copie && copie.maj || null; GEO.origine = "data.gouv.fr (mesures de la veille), par la copie GitHub";
    });
  }
  var depuisCopie = lire(E2_COPIE+"etat.json").then(function(txt){
    var j = JSON.parse(txt), out = []; copie = j;
    jours.forEach(function(d){ var c = j.compacts && j.compacts[d], n = j.fichiers && j.fichiers[d]; if(c) out.push(E2_COPIE+c); if(n) out.push(E2_COPIE+n); });   // version allégée d'abord, fichier brut en secours
    if(!out.length) journal.push("copie GitHub lue, mais sans fichier du "+frDate(jours[0])+" ni de la veille");
    return out;
  }).catch(function(e){ if(e!==0) journal.push("copie GitHub : état illisible"); return []; });
  var liste = depuisCopie.then(function(c){ return c.length ? c : lire(E2_BASES[0]+an+"/").then(function(html){
    var noms = {}; (html.match(/[A-Za-z0-9_.\-]+\.csv/g)||[]).forEach(function(n){ noms[n] = 1; });
    var out = [];
    jours.forEach(function(d){ var d2 = d.replace(/-/g,""); Object.keys(noms).sort().reverse().forEach(function(n){ if(n.indexOf(d)>=0 || n.indexOf(d2)>=0) out.push(E2_BASES[0]+an+"/"+n); }); });
    if(!out.length) journal.push("liste du dossier lue, mais aucun fichier .csv daté du "+frDate(jours[0])+" ou de la veille");
    return out;
  }).catch(function(){ return []; }); });
  return liste.then(function(urls){
    jours.forEach(function(d){ E2_BASES.forEach(function(b){ var u = b+an+"/FR_E2_"+d+".csv"; if(urls.indexOf(u)<0) urls.push(u); }); });
    function suivant(i){
      if(i>=urls.length) return Promise.reject(0);
      return lire(urls[i]).then(function(txt){
        try{ parseE2(txt,false,jourParis); }catch(e){ journal.push(court(urls[i])+" : "+e.message); throw 0; }
        luDu = urls[i];
        var hm = function(d){ return d.toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}); };
        if(urls[i].indexOf(E2_COPIE)===0){
          var dm = copie && copie.maj ? new Date(copie.maj) : null, vieux = dm && !isNaN(dm) && Date.now()-dm>3*36e5; GEO.copieMaj = copie && copie.maj || null;
          GEO.origine = "data.gouv.fr ("+urls[i].split("/").pop()+"), par la copie GitHub"+(dm && !isNaN(dm) ? " de "+hm(dm)+(vieux ? " (ancienne de plus de 3 h)" : "") : "")+", lu à "+hm(new Date());
        }else GEO.origine = "data.gouv.fr ("+urls[i].split("/").pop()+"), lu à "+hm(new Date());
      }).catch(function(){ return suivant(i+1); });
    }
    return suivant(0);
  }).then(function(){ return veille(); },function(){}).then(function(){ return nuit(); }).then(function(){ return prevhLire(); }).then(function(){
    GEO.busy = false; GEO.msg = ""; GEO.msgDetail = null; GEO.ajout = false; geoLireMontrer(false); geoCache(); geoPrepare(); refresh(); return true;
  },function(){
    GEO.busy = false; GEO.lcsqaJournal = journal; geoLireMontrer(true);
    if(!silencieux){
      var dg = journal.filter(function(l){ return !/^copie GitHub/.test(l); }), cg = journal.filter(function(l){ return /^copie GitHub/.test(l); });
      var refus = dg.length && dg.every(function(l){ return /refusé/.test(l); }), absent = dg.some(function(l){ return /code 404/.test(l); });
      GEO.msg = "Mesures non lues : "+(cg.some(function(l){ return /code 404/.test(l); }) ? "copie GitHub absente (tâche de copie non installée ou pas encore passée) ; " : cg.length ? "copie GitHub illisible ; " : "")+
        "data.gouv.fr : "+(refus ? "lecture refusée par le navigateur (autorisation absente sur files.data.gouv.fr)." : absent ? "fichier du jour introuvable." : "échec de lecture.");
      GEO.msgDetail = journal; geoPrepare(); refresh();
    }
    return false;
  });
}
// Bouton « Lire Geod'air » et lien « Autres sources » : masqués quand la lecture automatique réussit, montrés en cas d'échec
function geoLireMontrer(on){
  var el = document.getElementById("geoLire"); if(el) el.style.display = on ? "" : "none";
  if(!on){ var a = document.getElementById("geoAutres"); if(a) a.style.display = "none"; }
}
function readFiles(files){
  var premier = true, ncLus = 0, autres = 0;
  var jobs = [].map.call(files,function(f){
    if(/\.nc$/i.test(f.name)) return new Promise(function(res){
      var rn = new FileReader();
      rn.onload = function(){ lirePrevair(rn.result,f.name).then(function(){ ncLus++; res(""); },function(e){ res(f.name+" : "+e.message); }); };
      rn.onerror = function(){ res(f.name+" : lecture impossible"); }; rn.readAsArrayBuffer(f);
    });
    autres++;
    return new Promise(function(res){
      var rd = new FileReader(), isCsv = /\.csv$/i.test(f.name);
      rd.onload = function(){
        var msg = "";
        try{
          if(isCsv){
            var t = rd.result;
            if(/polluant/i.test(t.slice(0,600))){ parseE2(t,!premier || GEO.ajout); premier = false; GEO.origine = "fichiers chargés à la main"; }
            else{ var sep = t.indexOf(";")>=0 ? ";" : ","; if(parseCoordRows(t.split(/\r?\n/).map(function(l){ return l.split(sep); }))) saveCoords(); else msg = f.name+" : format non reconnu"; }
          }else{ if(parseWorkbook(new Uint8Array(rd.result))) saveCoords(); else msg = f.name+" : aucune coordonnée de station trouvée"; }
        }catch(e){ msg = f.name+" : "+e.message; }
        res(msg);
      };
      rd.onerror = function(){ res(f.name+" : lecture impossible"); };
      if(isCsv) rd.readAsText(f); else rd.readAsArrayBuffer(f);
    });
  });
  Promise.all(jobs).then(function(msgs){
    var m = msgs.filter(Boolean).join(" ; ");
    if(!autres){ prevApplique(m); return; }                                    // seulement des fichiers Prev'air
    GEO.msg = m; GEO.ajout = true; geoCache(); geoPrepare(); prevInfo(""); refresh();
  });
}


function geoInfo(t){ var el = document.getElementById("geoStatus"); if(el) el.innerHTML = t; }
function geoCache(){
  try{ localStorage.setItem("iatmo-geodair-v2",JSON.stringify({jour:parisDate(0),nuit:GEO.nuit||null,a:Date.now(),origine:GEO.origine,meas:GEO.meas,counts:GEO.counts,exclus:GEO.exclus,traf:GEO.traf,coords:GEO.coords})); }catch(e){}
}

/* ---------- Stations de fond ---------- */
// Stations urbaines, périurbaines ou rurales, d'influence « fond » (les rurales sous influence industrielle sont écartées)
function estFond(impl,infl){
  var i = norm(impl), f = norm(infl);
  return (i.indexOf("rural")>=0 || i.indexOf("urbain")>=0) && f.indexOf("fond")>=0;
}
function domaine(lon,lat){
  for(var i=0;i<DROM.length;i++){ var b = DROM[i][2]; if(lon>=b[0]-1 && lon<=b[2]+1 && lat>=b[1]-1 && lat<=b[3]+1) return DROM[i][0]; }
  return (lon>-8 && lon<12 && lat>40 && lat<53) ? "metro" : null;
}
var DOM0 = {metro:[2.5,46.5]}; DROM.forEach(function(d){ DOM0[d[0]] = [(d[2][0]+d[2][2])/2,(d[2][1]+d[2][3])/2]; });
function kmX(dom,lon){ return (lon-DOM0[dom][0])*111.32*Math.cos(DOM0[dom][1]*Math.PI/180); }
function kmY(dom,lat){ return (lat-DOM0[dom][1])*110.57; }
// Stations fictives de démonstration, utilisées tant que les fichiers réels ne sont pas lus
function simFond(){
  var meas = {}, coords = {}, n = 0, hNow = +new Intl.DateTimeFormat("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",hour12:false}).format(new Date()).slice(0,2);
  var d = parisDate(0).replace(/-/g,"/"), hours = [], counts = {};
  for(var h=0;h<=hNow;h++){ var hk = d+" "+(h<10?"0":"")+h; hours.push(hk); counts[hk] = 0; }
  function add(nom,lon,lat,impl,base){
    var code = "SIM"+(1000+n), i = n++, st = {nom:nom,org:"",impl:impl,infl:"Fond",h:{}}, urb = 0;
    CITIES.forEach(function(c){ var dx=(lon-c[0])*73, dy=(lat-c[1])*111; urb += c[2]*Math.exp(-(dx*dx+dy*dy)/(2*c[3]*c[3])); });
    var manque = [i%5===2, i%4===1, i%9===4, i%3===0, i%6!==0];            // polluants non mesurés par cette station
    hours.forEach(function(hk,hh){
      var f = 0.8+0.5*noise(lon*1.1+3,lat*1.7+hh*0.07), v = [
        (base[0]+22*urb)*profil(0,hh)*f, (base[1]-7*urb)*profil(1,hh)*(0.85+0.3*noise(lon*0.8,lat*0.9+hh*0.05)),
        (base[2]+9*urb)*profil(2,hh)*f*(0.7+0.9*noise(lon*0.35+9,lat*0.45)), (base[3]+6*urb)*profil(3,hh)*f*(0.6+1.1*noise(lon*0.35+9,lat*0.45)), 2+1.5*noise(lon*2,lat*2)];
      st.h[hk] = v.map(function(x,p){ return manque[p] ? null : Math.round(Math.max(0,x)*10)/10; }); counts[hk] += 4;
    });
    meas[code] = st; coords[code] = [lon,lat];
  }
  VILLES_GEO.forEach(function(v){ add("Station fictive – "+v[0]+" (urbaine)",v[1]+0.01,v[2]+0.012,"Urbaine",[20,55,17,9]);
    add("Station fictive – "+v[0]+" (périurbaine)",v[1]-0.09,v[2]+0.07,"Périurbaine",[13,62,14,7]); });
  for(var lo=-4.2;lo<8.3;lo+=1.45) for(var la=42.7;la<51;la+=1.05) add("Station fictive rurale "+n,lo+0.5*hash2(n,1),la+0.4*hash2(n,2),"Rurale régionale",[6,68,11,6]);
  DROM.forEach(function(dd){ var b = dd[2]; add("Station fictive – "+dd[1]+" (urbaine)",b[0]+0.45*(b[2]-b[0]),b[1]+0.5*(b[3]-b[1]),"Urbaine",[10,35,22,8]);
    add("Station fictive – "+dd[1]+" (périurbaine)",b[0]+0.6*(b[2]-b[0]),b[1]+0.42*(b[3]-b[1]),"Périurbaine",[6,38,20,7]); });
  return {meas:meas,coords:coords,hours:hours,counts:counts};
}
var VILLES_AASQA = ["Paris","Lyon","Marseille","Toulouse","Bordeaux","Nantes","Rennes","Lille","Strasbourg","Dijon","Orléans","Rouen","Ajaccio",   // capitales régionales, métropole et DROM
  "Fort-de-France","Basse-Terre","Cayenne","Saint-Denis","Mamoudzou"];
var VILLES_GEO = [["Paris",2.3488,48.8534],["Lyon",4.835,45.758],["Marseille",5.38,43.3],["Toulouse",1.444,43.604],["Lille",3.057,50.629],
  ["Strasbourg",7.752,48.573],["Bordeaux",-0.579,44.838],["Orléans",1.909,47.902],["Nantes",-1.553,47.218],["Rennes",-1.678,48.117],
  ["Rouen",1.099,49.443],["Dijon",5.041,47.322],["Ajaccio",8.737,41.919]];
/* ---------- Prévision jusqu'à minuit (prevision/derniere.json de la branche donnees, calculée à chaque passage de la tâche de copie) ----------
   Valeurs prévues aux stations de fond de métropole : climatologie de la station, persistance de l'écart et correction apprise avec la météo AROME
   (note méthodologique, § 6). Elles sont krigées comme les mesures ; une mesure déjà arrivée pour une heure prévue est gardée. */
var PREVH = null, PREVH_URL = "https://raw.githubusercontent.com/julienrude-glitch/IATMO/donnees/prevision/derniere.json";
var PREVH_ERR = {NO2:6, O3:13, PM10:10, PM25:5};             // écart quadratique jusqu'à minuit aux stations (test 2026, ZAS écartées, affichage 8 h)
function prevhLire(){
  return fetch(PREVH_URL,{cache:"no-store"}).then(function(r){ return r.ok ? r.json() : null; }).then(function(j){
    var L = j && j.lendemain;                                                    // juste après minuit, prévision du nouveau jour pas encore calculée : celle émise la veille pour ce jour
    if(j && j.jour===parisDate(-1) && L && L.jour===parisDate(0)) j = {jour:L.jour, emis:j.emis, base:j.base, heures:L.heures, stations:L.stations};
    PREVH = j && j.jour===parisDate(0) && j.heures && j.heures.length && j.stations ? j : null;
  }).catch(function(){});
}
function estPrev(hk){ return !!(hk && GEO.prevSet && GEO.prevSet[hk]); }
// Après-demain (depuis le 08/12/2026) : indice journalier prévu aux stations (clé « apres » de la prévision), krigé comme une heure unique
function apresDispo(){ var A = PREVH && PREVH.apres; return !!(A && A.jour && A.stations && Object.keys(A.stations).length>=10); }
function geoPrevAjout(src,list){
  GEO.prevSet = {}; GEO.prevSt = null; GEO.prevFin = null; GEO.prevEmis = PREVH ? PREVH.emis : ""; GEO.prevJour = state.day||0; GEO.prevDemain = false; GEO.prevApres = false;
  if(GEO.sim || !PREVH || PREVH.jour!==parisDate(0)) return null;
  var mx0 = 0, k; for(k in src.counts) if(src.counts[k]>mx0) mx0 = src.counts[k];
  var fin = null; for(var j=src.hours.length-1;j>=0;j--) if((src.counts[src.hours[j]]||0)>=0.4*mx0){ fin = src.hours[j]; break; }
  if(!fin) return null;
  // Après-demain : l'indice journalier prévu (maximum horaire pour NO₂ et O₃, moyenne pour les particules), posé sur une heure fictive de midi
  var A2 = PREVH.apres;
  if(state.day===2 && A2 && A2.jour && A2.stations){
    var hk2 = A2.jour.replace(/-/g,"/")+" 12", st2 = [];
    list.forEach(function(s){
      var v = s.dom==="metro" && A2.stations[s.code]; if(!v || !v.some(function(a){ return a!=null; })) return;
      var h = {}; h[hk2] = [v[0],v[1],v[2],v[3],null]; st2.push(Object.assign({},s,{h:h,prev:true,at:null}));
    });
    if(st2.length>=10){ GEO.prevSet[hk2] = 1; GEO.prevSt = st2; GEO.prevFin = fin; GEO.prevApres = true; return {hours:[hk2]}; }
  }
  // Lendemain (« Demain ») : les 24 heures prévues, expérimentales, sans mesure
  var L = PREVH.lendemain;
  if(state.day===1 && L && L.heures && L.stations){
    var st1 = [];
    list.forEach(function(s){
      var pv = s.dom==="metro" && L.stations[s.code]; if(!pv) return;
      var h = {}; L.heures.forEach(function(hk,i){ var v = pv[i]; if(v && v.some(function(a){ return a!=null; })) h[hk] = [v[0],v[1],v[2],v[3],null]; });
      st1.push(Object.assign({},s,{h:h,prev:true,at:null}));
    });
    var ok1 = L.heures.filter(function(hk){ return st1.filter(function(s){ return s.h[hk]; }).length>=10; });
    if(ok1.length){ ok1.forEach(function(h){ GEO.prevSet[h] = 1; }); GEO.prevSt = st1; GEO.prevFin = fin; GEO.prevDemain = true; return {hours:ok1}; }
  }
  var ix = {}, hs = [];
  var jourP = nuitActive() ? GEO.nuit.jour : fin.slice(0,10);                     // nuit : dernière mesure la veille, heures prévues du jour en cours
  PREVH.heures.forEach(function(h,i){ if(h>fin && h.slice(0,10)===jourP){ ix[h] = i; hs.push(h); } });
  if(!hs.length) return null;
  var st = [];
  list.forEach(function(s){
    var pv = s.dom==="metro" && PREVH.stations[s.code]; if(!pv) return;
    var h = {};
    hs.forEach(function(hk){
      var v = pv[ix[hk]], m = s.h[hk], o = [null,null,null,null,m ? m[4] : null], n = 0;
      for(var p=0;p<4;p++){ var x = m && m[p]!=null ? m[p] : (v ? v[p] : null); if(x!=null){ o[p] = x; n++; } }
      if(n) h[hk] = o;
    });
    st.push(Object.assign({},s,{h:h,prev:true,at:null}));
  });
  var ok = hs.filter(function(hk){ return st.filter(function(s){ return s.h[hk]; }).length>=10; });
  if(!ok.length) return null;
  ok.forEach(function(h){ GEO.prevSet[h] = 1; }); GEO.prevSt = st; GEO.prevFin = fin;
  return {hours:src.hours.filter(function(h){ return !GEO.prevSet[h] && h.slice(0,10)===jourP; }).concat(ok).sort()};
}
function nuitActive(){ return !!(GEO.nuit && !GEO.sim && !GEO.rejeu); }
var PREVH_ERR1 = {NO2:6, O3:15, PM10:10, PM25:5.5};          // lendemain : écart quadratique sur les 24 heures aux stations (test 2026, ZAS écartées, météo de l'archive)
var PREVH_ERR2 = {NO2:11, O3:14, PM10:6, PM25:3};           // après-demain : écart quadratique de l'indice journalier aux stations (9 août-23 novembre 2026, météo ARPEGE prévue 2 à 3 jours avant)
function prevhErrTxt(){ var e = GEO.prevApres ? PREVH_ERR2 : GEO.prevDemain ? PREVH_ERR1 : PREVH_ERR; return "NO₂ ≈ "+frSig(e.NO2)+", O₃ ≈ "+frSig(e.O3)+", PM₁₀ ≈ "+frSig(e.PM10)+", PM₂,₅ ≈ "+frSig(e.PM25)+" µg/m³"; }
function prevhEmisTxt(){ var d = PREVH && new Date(PREVH.emis); return d && !isNaN(d) ? d.toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"}).replace(":"," h ") : "—"; }
/* ---------- Prévision outre-mer : de la dernière heure mesurée d'un territoire jusqu'à 24 h plus tard ----------
   Les mesures des DROM arrivent avec plusieurs heures de retard. Au lieu de garder la dernière heure mesurée, la carte krige une valeur
   prévue à chaque station de fond : Ĉ(t+k) = max(0, Clim(t+k) + α(k)·[C(t) − Clim(t)]), t = dernière mesure de la station (k ≤ 24 h),
   Clim = médiane de la station par type de jour (semaine, week-end) et heure locale (Geod'air 2023 – novembre 2026, lignes invalides écartées),
   α(k) appris sur les mêmes données ; SO₂ : dernière mesure gardée. Pas de correction météo : elle n'a pas été apprise outre-mer.
   Test 2026 (appris sur 2025) : écart quadratique réduit, par rapport à la dernière mesure gardée, de 12 à 34 % pour le NO₂, de 6 à 32 % pour l'O₃,
   de 2 à 12 % pour les particules selon l'échéance (1 à 24 h). Désactivable par ?prevom=0. */
var DROM_PREV = {on:!/[?&]prevom=0(&|$)/.test(location.search), K:24};
var DROM_CLIM = {"FR37001":[[3.8,3.1,2.9,2.5,2.9,4.6,8.9,8.1,5,3.9,3.4,3.7,3.6,3.5,3.7,3.8,5.1,6.1,7.3,9.2,8.8,7.8,6.9,5.1,5,4.4,3.9,3.8,3.1,3.2,4.4,3.7,2.8,2.7,2.3,2.5,2.6,2.2,2.2,2.4,2.6,3.5,5.3,7.3,8.1,7.7,6.9,5.8],[16.5,16.9,17.1,16.4,15.6,13.4,11.5,18.6,28.4,33.7,35.8,35.5,35.2,34.4,33.7,32.4,30.5,28.2,24.3,20.2,19.1,18,16.6,16.7,15.3,16.2,16.1,15.4,15.5,14.8,13.9,21.9,29,33.5,34.6,35.1,35.1,34.6,33.6,32.5,30.4,29.5,25.6,20.3,16.8,16.9,16.3,16.3],[17.5,16.7,15.6,15.4,15.3,15,16.7,21.3,22.3,20.5,18.9,19.1,18.9,19,18.8,18.9,19.1,19.6,20.5,21.1,21.7,21.3,20,18.9,18.9,18.1,16.8,16.4,15.2,15.5,14.8,16.6,17.6,17.6,17.9,17.9,16.7,17.2,17.6,16.9,16.5,17.4,18.2,19.9,20.6,20.8,19.4,17.9],null],"FR37006":[[5.9,4.8,4.2,4,4.5,6.8,12.4,16.9,15.2,13.8,13.1,12.4,12.6,12.7,12.9,12.8,12.8,12.4,11.1,10.6,10.5,9.6,8.2,7.2,7,6,5.8,5.6,5.2,5.7,8.6,12.3,12.3,12.6,12,11.8,12.4,12.2,12.7,12.5,12.4,11.1,9.9,10.8,10.4,9.9,9.3,8.4],[24,24.3,24.7,24.2,23.5,22.6,17.9,13.8,17.2,19.4,20.9,21.8,20.6,19.4,18.7,18.2,17.8,19.1,21.4,21.9,21.4,22.3,22.4,23.6,22.1,23.6,23.7,23.2,23,22.6,20.8,18.1,19.1,20.8,21.3,20.9,20.4,19.7,18.6,18.3,17.9,18.7,22.4,22.6,22.5,22.7,22.8,22.6],[15.9,15.1,14.4,14.1,14.1,15.2,18.1,21.2,19.4,16.3,15,15.6,15.6,15,13.3,12.9,13.7,15.4,18.4,20.6,19.8,18.7,17.6,16.8,16.4,16.3,16.2,15.4,14.6,14.9,16,16.1,14.5,13.8,13,12.4,12.1,12.1,11.9,12.2,12.8,14.6,17.7,20.1,20,19.1,17.6,17.3],[6.8,6.2,5.9,5.8,5.8,6.1,6.7,7.5,6.9,6.2,6,6,6,5.8,5.7,5.6,6.1,6.8,8.3,9.5,9,8.2,7.9,7.4,7.7,7.4,7.2,6.8,6.7,6.4,6.6,7.1,6.7,6.1,6.1,6.1,5.9,6.2,6.3,6.2,6.6,7.2,8.5,9.3,9.3,8.6,8,7.5]],"FR37010":[[9.5,9.2,9,10,11.1,12.9,17.8,21.9,19.1,17.9,16.9,15.9,14.6,13.3,11.8,10,9.2,9.1,10.2,10.9,10.3,10.6,10.2,9.3,10.7,10.4,10.4,11,10.9,12.2,14.9,17.9,16.7,15.9,16.1,14.7,12.8,11.3,9.4,8.5,7.1,6.7,8.5,9.9,11.5,11.2,11.2,10.7],[30.4,29.7,29.9,29.4,29.9,28,24.5,21,22.9,24.5,24.9,25.6,25.4,25.3,25.3,25.3,25.4,25.7,26.3,26.4,27.5,27.6,28.3,28.9,27.9,28.3,28.4,30,29.3,28.5,26.6,23.8,24.6,25.2,25.8,25,25.7,25.8,26.3,26.2,27.1,27.5,28.6,27.5,27.6,27.7,28.4,28.7],[11.5,11,11,11,11,11.3,12.7,15.2,15.8,14.6,15.2,15.7,15.2,14.4,13.3,13,13,13.1,13.8,13.6,13.1,12.8,12.2,12,12.4,12.2,11.7,11,10.9,11.5,11.5,12.1,12.8,12.4,12.9,12.6,12.5,12,11.9,12.1,12.6,12.5,13.2,13.8,13.3,12.7,12.6,11.8],[5.1,4.9,4.8,4.7,4.8,4.9,5.2,5.8,6,5.8,6.1,6.2,5.8,5.7,5.7,5.6,5.8,6.1,6.5,6.2,5.9,5.7,5.6,5.4,5.9,5.7,5.4,5.2,5.2,5.2,5.5,5.5,5.8,5.8,5.8,5.6,5.7,5.4,5.4,5.4,5.8,6,6.1,6.1,5.8,5.7,5.7,5.3]],"FR37041":[[0.3,0.3,0.3,0.3,0.3,0.4,0.4,0.4,0.4,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.4,0.4,0.4,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.4,0.4,0.4,0.4,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.3,0.3],null,[17.5,17.9,17.7,18,16.9,17.8,18.2,18.2,18.9,17.7,18.6,18.9,18.2,18.4,18.8,18.8,19,19.5,18.9,18.4,18.4,18,18.8,18.4,19.2,19,19,18.9,18.4,18.3,17,18.4,19.3,19.8,18.2,18.9,19.2,18.5,19,18.6,18.7,18.7,19.4,18.6,18.7,18.7,18.5,18.5],null],"FR37095":[[0.4,0.2,0.1,0.1,0.1,0.3,1,1.5,1.3,1.1,1,1,0.8,0.8,0.7,0.8,0.9,1.1,1.2,1.2,0.8,0.6,0.4,0.4,0.6,0.3,0.3,0.2,0.2,0.3,0.5,0.7,0.8,0.7,0.6,0.5,0.6,0.5,0.5,0.5,0.6,0.7,0.9,1,0.8,0.6,0.5,0.5],[29.1,30.2,30,29.9,30.5,30.7,30.4,29.9,30.7,31.7,31.8,31.8,31.9,31.4,30.9,30,29.3,29,28.1,28.7,28.2,28.3,28.8,28.8,28.2,28.6,29,28.7,28.8,30.6,29.9,29.9,30.4,32,32.4,32.5,32,31.6,31.1,30.6,29.1,28.8,28.6,27.2,26.9,27.4,28.4,29],[10.8,10.9,10.7,10.7,10.9,11,11.3,11.7,12.6,13,14,13.6,12.2,12.4,12.9,13.9,15.4,15.2,14.8,13.1,11.8,11.4,11.6,11.5,12.6,11.6,11.6,11.4,11.6,10.9,11.4,11.8,12.1,13.2,13.4,13.6,12.8,13.2,11.9,13,13.5,14.5,14.4,12.9,13.2,12.6,11.5,12.1],[4.9,4.7,4.7,4.7,4.6,4.7,4.7,4.8,5.1,5.4,5.4,5.6,5.3,5.3,5.3,5.5,5.4,5.5,5.4,5.3,5.1,4.9,5,5,5.4,5.2,5.1,5.2,5.3,5.1,5.3,5.2,5.5,5.7,5.7,5.8,5.5,5.5,5.3,5.3,5.4,5.5,5.7,5.5,5.4,5.3,5.1,5.3]],"FR38001":[[4.4,3.7,3.4,3.5,5,10.4,18.2,14.9,8.2,5.6,4.7,4.5,4,3.6,3.8,4.3,5.5,6.6,8,9,9.3,7.9,6.8,5.9,8.8,6.6,6.5,5.6,6,7.1,10.6,8.4,4.6,3.8,3.3,3.4,3,2.4,2.4,2.7,3.2,4.4,6.5,8.4,10.5,9.3,8.2,7.8],[32.7,33.6,33.9,34,31.8,26.1,18.5,25.5,37.9,46,50.3,52.2,52.5,51.3,50.2,49.1,47.7,45.1,39.8,35,30.9,30,30.4,31.5,26.8,28.9,28.9,30.2,30,29.9,25.1,31.4,40.9,50,53.2,54.3,53.8,54.6,54,52.9,51.2,47.5,39.5,33,29.7,28.8,28.8,28.8],[7.6,7.5,7.2,7,7,7.3,8.8,10.8,10.4,9.9,10,9.6,9.5,9.4,9.3,9.2,9.3,10,10.7,10.8,10,9.2,8.6,8.2,8.2,7.8,7.3,6.8,6.6,6.5,7.1,7.7,8,8.4,8.6,8.9,8.6,8.4,8.5,8.4,8.5,8.8,9.4,9.3,9.4,9.1,8.6,8.2],[3.3,3.1,2.9,2.9,2.8,2.9,3.5,4.2,4,3.8,3.8,3.8,3.8,3.7,3.7,3.7,3.8,4,4.1,4.3,4.1,3.8,3.6,3.5,3.4,3.2,3,2.7,2.6,2.6,2.7,3.2,3.5,3.6,3.5,3.8,3.8,3.8,3.7,3.6,3.7,3.8,4.1,4.3,4.2,3.9,3.6,3.6]],"FR38002":[null,[38.9,38.9,39.3,40,40,39.4,38,38,41.8,46.5,49.7,51.6,51.8,51,50.4,48.7,47.9,45.6,40.4,36,34.8,36,36.8,37.8,37.2,37.5,36.8,38.3,39.6,39.2,37.7,39.1,43.1,49.2,52.4,52.7,53.1,52.6,51.7,51,48.1,46,40.3,37.1,34.7,34,35.3,36.6],null,null],"FR38011":[[8.1,6.8,6.1,6.5,8.3,12.5,17.1,16.1,7.8,4.6,3.9,3.6,3.4,3,3.1,3.4,3.8,4.1,5.3,6.7,10.2,12.1,11.2,10.2,10.5,9.6,8.5,7.4,7.6,8.1,9.1,8.2,4.8,3.6,3.4,3.3,3.2,2.8,2.6,2.8,2.9,3.9,5.6,7.5,10.8,12.7,11.7,11.1],[23.2,24.3,24.5,23.9,23.2,18.7,14.8,18.3,28.4,40.6,43.7,44.2,44.3,44.5,44.1,42.9,42.6,40.5,36.2,28.6,25,21.5,20.8,21.2,20.9,21.4,23.2,23.7,24.6,23.9,23.2,25.7,32.2,40,43.1,45.2,45,44.7,43.9,44.6,44.3,40.8,36.5,28.3,22.8,20.9,19.9,20.6],[11.8,11.8,10.5,10.6,10,10,14.5,14.5,15.6,15.6,15.5,15.4,13.6,13.6,12.8,12.8,13.2,13.2,14.4,14.4,14.3,14.3,12.4,12.4,12.5,12.5,10.9,10.9,10.4,10.4,13,13,14.4,14.4,13.8,13.8,12.2,12.2,11.5,11.6,12.2,12.2,14.1,14.1,13.9,13.9,12.5,12.5],[3.6,3.6,3.4,3.4,3.1,3.1,5,5,6.4,6.4,5.8,5.8,4.9,4.9,4.3,4.3,3.8,3.8,4,4,4,4,4.2,4.2,4.1,4.1,3.5,3.5,3.4,3.4,5.1,5.1,6.2,6.2,6.2,6.2,5.3,5.3,4.6,4.7,4.4,4.4,4.4,4.4,3.9,3.9,4,4]],"FR38014":[[8.6,7.8,7.1,7.2,8.2,11.5,18.8,19,13.6,9.5,8.6,7.9,7.2,6.7,7,7.8,9.1,10.8,14.4,16.4,16.1,13.9,12.2,10.2,10.8,10.1,9.1,8.4,8.1,9.1,12.2,11.4,9.4,7.3,7.2,7.2,6.3,6,6,6.2,6.5,9.3,13,17.5,16.2,14.4,12.7,10.8],[27.1,28.8,29.4,29.4,27.1,24.4,18.1,23.2,33.2,44.7,49.5,50.5,51.1,50.8,49.5,47.8,45.8,41.6,32,23.6,20.8,20.4,22.3,23.9,24,26.5,26.1,28.1,29.2,27.9,23.9,26.8,35.8,44.9,51.1,52.9,52,51.5,52.5,51.8,49.4,43,33.2,24.7,21.6,19.9,21.6,24.4],[9.4,9.4,8.4,8.4,8.2,8.2,14.8,14.8,16.2,16.2,14.2,14.2,12.2,12.2,10,10,9.7,9.7,12.2,12.2,12.2,12.1,10.8,10.8,9.8,9.8,8.7,8.7,8.7,8.7,15,15,16.1,16.1,14,14,11.8,11.8,9.4,9.4,8.8,8.9,11.1,11.1,11.8,11.8,10.5,10.5],null],"FR38016":[[0.6,1.8,1.7,1.7,1.8,2.2,2.5,2.5,2.4,2.1,2.2,2.4,2.5,2.3,2.4,2.8,3.3,3.3,3.9,3.7,3.3,2.8,2.2,2,1.1,2.1,1.8,1.9,1.9,2,2.1,2,2,2,2.2,2.3,2.3,2.1,2.2,2.5,2.8,3.5,4.5,4,3.2,2.7,2.5,2.1],[42.2,42.4,41.8,42.2,41.7,41.7,42.4,47.5,51.8,56.2,56.2,59.5,60.7,60.3,59.3,57.6,55.2,50.1,42.8,38.5,36.7,37.5,40.2,40.2,35.4,36.8,37.2,37.6,38.7,37,38.2,45.3,51.8,56.6,58.6,60.5,60.2,59.8,60.6,59.3,56.5,52,42.6,35.8,35.4,37.1,38.2,38.6],[3,3,2.8,2.8,2.6,2.6,2.7,2.7,3.1,3.1,3.5,3.5,3.7,3.7,4,4,3.9,4,3.8,3.8,3.6,3.6,3.4,3.4,3,3,2.9,2.9,2.6,2.6,2.7,2.7,2.9,2.9,3.2,3.1,3.4,3.5,3.6,3.6,3.5,3.5,3.5,3.5,3.2,3.2,3.2,3.2],null],"FR38017":[null,null,[4.8,4.8,4.5,4.5,4.4,4.3,5.6,5.6,6.8,6.8,6.4,6.4,5.5,5.5,4.8,4.8,4.4,4.4,4.3,4.3,4.3,4.3,3.9,3.9,4.7,4.7,4.4,4.4,4.2,4.2,5.5,5.5,6.7,6.7,5.9,5.9,5.4,5.4,4.8,4.8,4.6,4.6,4.6,4.6,4.7,4.7,4.1,4.1],[2.1,2.1,1.9,1.9,1.8,1.8,1.8,1.8,2.3,2.3,2.3,2.3,2,2,1.8,1.8,1.8,1.8,2.1,2.1,2.2,2.3,2.1,2.1,2.1,2.1,1.9,1.9,1.7,1.7,1.9,1.9,2.1,2.1,2.3,2.3,1.9,1.9,1.8,1.8,1.6,1.6,1.9,1.9,2.2,2.2,2.2,2.2]],"FR38020":[[4.9,4.5,4.1,4,4.3,6,9.9,10.6,8.2,6.5,5.7,5.5,5.1,4.7,5.1,6.1,6.7,8,11.2,12.1,9.9,8,6.4,5.7,5.5,5.2,4.7,4.2,4.3,5,5.6,5.7,4.8,4.6,4.3,4.4,4,3.3,3.4,3.3,4,5.8,9.2,10.4,8.9,7.6,6.3,5.6],[33.5,34.1,33.5,34.4,34.5,32.2,28.6,30.8,38.5,45.3,51.8,53.5,53.8,53.6,52.5,50.4,48.8,46.2,39.8,34.4,33.1,33.1,32.8,32.7,32.9,33,33.6,34.7,35,34.2,32.2,34.8,42,47.7,51.9,54.2,54.5,55.3,53.9,52.5,49.8,47.2,41.3,34.2,32.5,33,33,33.8],[5.9,5.9,4.6,4.6,3.8,3.8,7.2,7.2,10.6,10.6,12,12,11.9,11.9,11.3,11.3,10.1,10.1,9.9,9.9,8.8,8.7,7.7,7.8,6.1,6.1,4.8,4.8,4,4,5.3,5.3,8.5,8.5,9.7,9.7,9.5,9.5,9.6,9.6,8.5,8.5,8.7,8.6,8,8.1,7.3,7.3],[2,2,2.2,2.2,2.1,2.1,3.5,3.5,3.7,3.7,4.3,4.4,4,4,2.8,2.8,1.8,1.9,1.7,1.7,1.8,1.8,1.7,1.7,2.4,2.4,2.3,2.3,2.2,2.2,3.5,3.5,3.5,3.5,3.8,3.8,3.9,3.9,3,3,2.2,2.3,2.2,2.2,2.4,2.4,2.2,2.2]],"FR38021":[[5.4,4.2,3.9,3.9,4.1,6.5,13.3,14.6,6.3,3.5,2.8,2.5,2.2,2.2,2.2,2.3,2.3,2.8,4.7,8.5,9.4,8.8,8,7.2,7.6,5.9,5.2,4.9,4.7,5.2,6.1,5.7,3.7,2.7,2.1,1.9,2,1.9,1.9,2,2.2,2.6,4.4,7.8,9.6,9,8.7,7.9],[36.3,37.8,37.8,38.3,37.5,35.6,28.1,28.7,38.7,46.3,50.7,53.5,54.1,53.8,53.1,52.4,51.5,49.1,43.2,35.9,34.2,34.2,33.7,34.5,34.2,35.1,36.6,36.5,38.1,36.3,36,36.7,42.7,47.3,51.4,53.3,54.1,54,54,52.7,51.3,49.6,42,37,33.1,34.3,35.6,35.6],[11.9,11.9,10.3,10.3,10.1,10.1,14.4,14.4,16.1,16.1,15.6,15.8,14.7,14.7,13.6,13.6,14.6,14.6,17.6,17.6,16.6,16.5,14.2,14.2,12.1,12.1,10.1,10.2,9.5,9.5,10.9,10.9,12.7,12.7,12.9,12.9,12.8,12.8,12.4,12.4,13,13.1,16.5,16.5,15.4,15.4,13.4,13.4],null],"FR39008":[null,null,[14.6,14.4,13.9,14,14.1,14.1,14.9,15.6,16.6,16.4,15.9,15.7,15.1,14.8,14.5,14.3,14.6,15.3,15.6,15.3,15,14.9,14.7,14.9,14.9,14.9,15.2,14.7,14.7,14.4,14.5,14.6,15,14.9,14.4,13.8,13.9,13.8,13.8,13.6,14.1,15.2,15.4,15.9,15,14.8,14.5,14.1],[6.4,6.2,6,6,6,5.9,6,6.6,7.3,7.2,7.3,6.9,6.6,6.6,6.7,6.7,6.9,7.4,7.6,7.4,7,6.8,6.5,6.6,6.7,6.7,6.7,6.6,6.6,6.2,6.4,6.5,7.2,7.1,6.8,6.8,6.4,6.5,6.5,6.5,6.8,7.2,7.2,7,6.7,6.5,6.4,6.4]],"FR39009":[[2.7,2.4,2.4,2.4,3.3,7.1,12.8,12.4,10.8,9.7,9.4,9.6,9.6,9,8.6,9,9.5,10.6,10.9,9.9,7.7,6.1,4.7,3.7,3.7,3.2,3,2.5,3,3.7,5.4,5.3,5.4,5.5,6,6.2,5.2,4.4,3.8,3.6,4.1,5.3,6.8,7.7,6.3,5,3.9,3.2],[32.7,32.3,32.1,31.7,31.1,28.6,27.1,29,32.6,34,34.5,34.5,34.7,33.9,33.7,33.2,33,30.7,29.4,28.8,30.1,30.4,31.8,31.1,32,30.9,30.1,30.1,29.5,29.6,28.9,32,34.5,35.8,36.8,36.4,35.7,35.5,35.9,36.4,36.3,33.8,30.4,29.9,31.3,31,32.7,32.1],[16.5,16.2,16.4,16.1,16.5,17.1,18.4,19.9,19.5,18.2,17.5,17.2,16.8,16.5,15.8,15.6,15.7,16.2,16.6,17.1,17,17.2,16.8,17.1,17.1,16.7,17.1,16.6,16.5,16.9,17.2,16.8,16.6,17.6,16.9,16.7,15.6,15.8,14.6,14.7,14.8,15.9,16.7,16.7,17.2,17.1,16.6,16.4],[6.5,6.2,6.1,6.2,6,6,6.3,6.9,6.9,7.1,7.2,7,6.9,6.7,6.6,6.7,6.7,6.7,7,7.2,7.2,7,6.7,6.7,7.2,7,7.1,7,6.8,6.8,7.1,7.1,7.2,8.1,8.2,7.7,7,6.8,6.2,6.3,6.3,6.3,7.2,7,7.2,7.3,7,6.6]],"FR39014":[[0.5,0.5,0.5,0.4,0.5,0.6,1,1.6,1.9,2,2.3,2.2,2.2,2.1,1.9,1.7,1.9,1.7,1.8,1.6,1.2,1,0.8,0.6,0.7,0.6,0.6,0.5,0.5,0.5,0.7,0.9,1.2,1.5,1.7,1.7,1.9,1.5,1.5,1.3,1.2,1,1.3,1.2,1.1,0.9,0.8,0.7],[38.7,38.9,39.2,39.5,39,39,39.5,39.4,41.6,42.7,43.3,42.7,43,41.3,40.3,39.5,39,38.5,36.8,36.6,36.9,36.5,36.9,37.8,38,37.7,37.9,38.4,39.1,39.7,39.7,40.1,41.4,42.5,42.5,42.4,41.3,40.3,40.2,40.1,38.5,37.9,36.8,36.3,37.6,38.4,39.3,38.4],[13.6,13.3,13.5,13.2,13.2,12.8,13.2,14.7,15.7,16.2,16.3,15.7,15.1,14.6,14.1,14.2,16.1,16.8,16.7,16.1,14.8,14.6,14.4,14.2,14.4,14.1,13.9,14.4,14,14.1,14.4,15.4,15.9,16,16.2,15.6,15.2,15,15.4,15.4,15.5,15.5,16.3,15.3,14.8,14.7,14.3,14.1],[6.7,6.5,6.6,6.6,6.4,6.4,6.3,6.6,7.1,7.1,7.2,7.1,7,6.7,6.8,6.8,7,7.4,7.5,7.1,7.2,7,6.9,6.8,7.1,6.8,6.8,7,7,6.8,6.8,7.1,7.1,6.7,7.1,6.5,6.4,6.6,6.8,7,7,7.2,7.2,6.9,6.9,6.9,6.7,6.7]],"FR39015":[null,null,[14.4,14.3,14.4,13.9,13.8,14.1,15.4,15.5,15.7,15.7,15.2,14.8,14.2,14.2,14.2,13.8,14.4,14.8,15.4,15.3,15.2,15.1,15,15,15.4,15.2,15.4,14.8,14.8,14.7,15.8,15.2,14.1,14.8,14.2,13.9,13.9,13.6,13.6,13.2,13.4,14,14.9,15.3,15.1,14.3,14.4,14],[6.2,6,5.9,5.7,5.7,5.9,6.1,6.3,6.4,6.5,6.7,6.6,6.4,6.2,6.2,6.1,6.5,6.7,6.8,7,6.8,6.5,6.5,6.4,6.8,6.5,6.6,6.6,6.5,6.4,7.1,6.9,6.5,6.6,6.7,6.3,6.1,6.1,6.3,6,6.2,6.6,6.7,6.9,6.9,6.7,6.4,6.3]],"FR39016":[[0.2,0.1,0.2,0.2,0.3,0.6,1.3,2.1,2.8,2.8,2.7,2.7,2.6,2.5,2.3,2.1,2.5,2.2,1.8,1.5,1.2,0.8,0.5,0.3,0.3,0.2,0.2,0.2,0.2,0.3,0.7,1.3,1.7,2.4,1.7,2,1.6,1.2,1,0.9,1.2,1.2,1.4,1.3,1,0.7,0.4,0.3],[40.7,40.2,40.6,40.8,40.7,40.7,40.4,40.4,38.2,38,37.1,37.2,37.5,38,36.7,36.8,36.7,37,36.7,37.1,37.3,38.1,38.3,38.5,40.9,40.8,41.9,41.3,41.5,39.9,41.4,42.1,41.3,40,40.2,39.1,39.2,38.7,38.8,37.6,37.2,38,38,38.3,39.4,38.8,39.3,40.3],[13.5,13.4,13.3,13.3,13.4,13.4,13.8,13.9,14.3,14.4,14.4,14.2,14.4,14.1,13.8,13.5,13.6,13.4,13.3,13.8,13.7,13.8,13.7,13.8,13.6,13.7,14.1,14.2,14.1,13.8,13.8,13.6,13.8,14.3,13.8,13.8,13.9,14.2,13.9,13.7,13.6,14.1,13.8,14.7,14.4,14.2,14.1,13.7],[5.6,5.6,5.5,5.5,5.6,5.4,5.7,5.6,6,6.2,6.2,6,6,6.1,6,5.7,5.7,5.6,5.5,5.7,5.6,5.5,5.7,5.7,5.9,5.7,6,6,6,5.8,5.8,5.8,5.8,5.9,5.9,5.8,5.7,5.8,5.7,5.5,5.8,6,6.1,6,5.9,5.8,5.9,5.8]],"FR39017":[[1.9,1.5,1.3,1.3,1.4,2.3,5.7,6.9,4.8,3.5,3,2.8,3,2.7,2.6,2.7,3.3,4.8,6,6.2,5.4,4.3,3.3,2.6,2.7,2.2,1.9,1.8,1.7,1.9,2.6,3,3,2.3,2.2,2.2,2.3,2,1.9,1.8,2.1,2.9,4.3,5.2,5,4.3,3.3,2.7],[39.7,39.5,39.7,40.5,40.2,39.7,36.9,37.3,41.1,43.8,44.9,44.9,44.5,44.1,43.3,42.8,41.1,39,36.9,35.5,36.4,37.2,38.5,38,38.9,38.5,40.8,39.4,39.8,39.3,39.2,40.2,43.7,45,46.2,44.9,44.7,44.9,44.9,44,44.1,42,38.8,39.1,38,36.7,39.7,38.1],null,null],"FR40006":[null,[38.9,37.7,37,35.9,34.2,30.8,27.1,27.4,34.1,40.2,41.9,42.4,41.7,41.2,40.5,39.8,39.7,39.4,39.1,39.2,39,39.4,39.5,39.8,38.9,39.2,37.1,36.3,32.6,31,28.6,29.4,34.9,40.6,42.9,42.5,42.2,41.5,41,40.2,39.9,39.3,39.5,39.5,39.5,39.4,40.4,39.3],[11.9,12.2,12.6,12.8,12.7,13.4,14,14.4,14.2,12.8,12.9,12.2,12.1,12.4,12.3,11.9,11.6,11.8,12.1,12,11.8,11.7,11.9,11.9,12.8,13.1,13.1,13.1,13.1,13.4,13.9,13.9,13.5,12.6,12.5,12.4,12.4,12.3,12,11.9,11.8,12.3,12.3,11.9,11.9,11.6,11.7,11.8],[5.8,5.8,5.9,6,6,6.1,6.2,6.4,6.5,6.2,6,6.1,6.1,6.3,6.2,5.9,5.7,5.9,5.8,6.1,6,6.1,6,5.9,6.3,6.5,6.3,6.4,6.2,6.2,6.5,6.9,7,6.6,6.9,6.9,6.9,6.6,6.3,6.5,6.3,6.5,6.6,6.5,6.7,6.6,6.4,6.5]],"FR40007":[[1.8,1.6,1.5,1.4,1.5,1.9,3.4,3.6,1.9,1,0.9,1,1.1,1.1,1.2,1.4,1.7,1.8,2.5,3,3,2.5,2.1,2,2,1.6,1.7,1.6,1.6,1.8,1.9,1.7,1.1,0.8,0.7,0.8,0.9,0.9,0.9,0.9,0.9,1.1,2,2.8,3.2,2.7,2.6,2.3],[19.4,16.7,15.1,13.6,12.3,11,8.6,14.1,26.3,34.7,38.5,39.9,40,39.8,38.2,37.3,36.1,34.9,31.2,29.5,28.6,27.4,25.4,22.6,18.6,17.1,16.5,14.7,12.9,11.1,10.1,17,28.1,35.2,38.1,39,39.8,39.4,38.7,38.8,37.8,36,32.7,29.7,27.7,25.7,23.9,22.3],[12.8,12.2,12,11.2,11.1,11.7,12.1,13.7,15.1,15.6,16.2,16.7,17.6,17,18.2,17.9,17.5,16,14.6,14.6,13.9,14.3,14.6,14.1,14.9,13.5,12.9,13.2,12.8,13.3,12.8,13.5,14.5,14.9,15.7,16.4,15.4,17.2,17.3,17.3,16.2,15.1,14.9,14.4,14.1,14.9,13.9,12.6],null],"FR40008":[null,null,[14.5,14.1,13.8,13.4,13,13.1,14.4,18.5,20.4,19.4,19.8,19.5,20.2,20.3,20.2,17.9,17.2,16.5,15.9,15.6,15.6,14.9,14.8,14.5,15.6,14.9,15.4,14.8,13.3,13.5,14.1,15,16.1,16.6,16.1,16.4,16.8,16.3,16.9,16.1,15.6,15.6,15.3,15.1,14.8,15.4,15.2,15.4],[6.5,5.9,5.8,5.8,5.9,5.8,6,6.9,7.8,8.1,8.4,8.7,8.6,9.1,8.8,8.5,8.1,7.7,7.3,7.4,7.1,7,6.8,6.6,7.1,7.3,7.1,6.7,6.9,5.8,6.7,6.7,6.6,8.1,8.6,8.8,8.5,8.9,8.7,8.6,8.2,7.8,7.4,6.8,6.3,7.2,6.8,7.1]],"FR40010":[[0.4,0.4,0.4,0.4,0.4,0.4,0.5,0.5,0.5,0.4,0.3,0.3,0.2,0.2,0.2,0.3,0.2,0.3,0.4,0.4,0.3,0.3,0.4,0.3,0.3,0.4,0.4,0.4,0.5,0.5,0.5,0.4,0.3,0.3,0.2,0.2,0.1,0.1,0.1,0.1,0.1,0.2,0.3,0.3,0.3,0.3,0.3,0.3],[24.8,21.2,16.5,14.2,12.5,11.2,10.4,15.1,27.1,37,41,42.3,42.2,40.9,40,39,38.3,37.7,34.8,32,31.6,31.3,30.1,28.2,25,20.6,17.1,13.8,11.1,9.8,8.8,14.1,27.3,37.2,41.8,44,43.3,42.5,42,40.9,40.5,39.1,35.8,32.9,32.2,32.7,30,29.1],null,null],"FR43002":[[1.5,2,1.7,1.9,1.9,2.1,3.1,3.9,3.6,3.2,2.9,2.9,2.8,2.9,3.1,3.2,4.2,5,5.2,4.4,3.6,2.8,2.3,1.9,1.4,1.5,1.6,1.8,1.6,1.8,2.3,3.1,2.9,2.6,2.4,2.7,2.6,2.3,2.6,3,3.5,4.5,5.1,4,3.6,2.4,1.9,1.7],[51,50.6,50.6,51.2,51.2,50.8,48.7,47.5,49.5,50.9,51.8,52.5,52.3,51.3,49.9,50.2,48.8,47.2,46.2,47.2,48.8,50.6,51.8,51.8,53,51,51.9,51,50.7,50.8,50.2,48.1,49.9,51.8,52.4,51.8,51.5,50.7,50.3,49.8,47.4,46.6,44.1,45.7,47,50.1,49.8,50.6],[9.5,9.2,9.2,9.2,9.5,10.5,15.1,19.4,21.1,20.5,21.1,20.8,20.3,20.1,20.9,21.1,22.6,26.7,26.3,19.9,16.1,13.3,11.5,10.4,9.4,9.4,9.2,9.1,9.5,10,14.6,17.8,19.4,19.2,20.1,21.1,20.2,19.3,20.6,21.8,23.2,27.3,27.8,20,16.4,13.3,11.6,10.4],[4.9,4.8,4.8,4.7,4.7,5.1,6.2,7.5,8.1,8.2,8.2,7.9,7.4,7.3,7.3,7.4,8.6,10.3,12.1,9.4,7.6,6.3,5.6,5.3,5,4.9,4.6,4.7,4.7,5.1,6.2,7.8,7.8,8.6,8.6,8.8,8.4,8.1,8.4,9.1,9.5,12.1,13.2,10.2,8.3,6.8,6.4,5.8]]};   // station → NO₂, O₃, PM₁₀, PM₂,₅ : 48 médianes (semaine 0 à 23 h, puis week-end 0 à 23 h, heure locale), null si non mesuré
var DROM_ALPHA = [[0.81,0.66,0.58,0.52,0.48,0.45,0.43,0.42,0.42,0.42,0.42,0.42,0.41,0.4,0.39,0.39,0.4,0.4,0.41,0.43,0.46,0.49,0.54,0.56],[0.94,0.9,0.85,0.82,0.79,0.76,0.74,0.72,0.71,0.7,0.69,0.69,0.68,0.68,0.68,0.68,0.69,0.69,0.7,0.71,0.72,0.73,0.74,0.75],[0.95,0.91,0.88,0.85,0.83,0.8,0.78,0.76,0.74,0.72,0.7,0.69,0.68,0.66,0.65,0.64,0.63,0.62,0.61,0.6,0.59,0.58,0.57,0.56],[0.92,0.86,0.83,0.8,0.78,0.75,0.73,0.71,0.69,0.67,0.66,0.64,0.62,0.61,0.59,0.58,0.57,0.56,0.54,0.53,0.52,0.52,0.51,0.5]];   // α(k), k = 1 à 24 h
var DROM_ERR = [[2.6,3.3,3.6,3.8,3.9,4.0,4.0,4.0,4.1,4.0,4.0,4.0,4.1,4.1,4.1,4.1,4.1,4.1,4.1,4.0,4.0,3.9,3.7,3.6],[5.1,6.8,7.9,8.6,9.1,9.6,9.9,10.2,10.4,10.5,10.6,10.7,10.7,10.8,10.8,10.7,10.6,10.6,10.5,10.3,10.1,10.0,9.8,9.7],[5.3,7.0,8.2,9.1,9.8,10.4,10.9,11.4,11.7,12.1,12.4,12.6,12.9,13.2,13.4,13.6,13.8,13.9,14.1,14.2,14.3,14.4,14.6,14.7],[2.5,3.1,3.5,3.8,4.0,4.2,4.4,4.5,4.6,4.7,4.8,4.9,5.0,5.1,5.2,5.3,5.3,5.4,5.4,5.5,5.5,5.6,5.6,5.7]];   // écart quadratique aux stations à k h d'échéance (appris sur 2025, test 2026, µg/m³)
function cleTU(hk){                                // clé de Paris « AAAA/MM/JJ HH » → instant TU (ms)
  var m = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2})/.exec(hk||""); if(!m) return NaN;
  var b = Date.UTC(+m[1],+m[2]-1,+m[3],+m[4]), t = b;
  for(var k=0;k<2;k++){ var c = cleParis(new Date(t).toISOString().slice(0,13).replace("T"," "),0); t -= Date.UTC(+c.slice(0,4),+c.slice(5,7)-1,+c.slice(8,10),+c.slice(11,13))-b; }
  return t;
}
function prevDom(dom,hk){ var d = GEO.domPrev && GEO.domPrev[dom]; return !!(d && hk && d.set[hk]); }
function estPrevD(dom,hk){ return !dom || dom==="metro" ? estPrev(hk) : prevDom(dom,hk); }   // heure prévue sur ce territoire
function domClim(code,p,t,dom){                    // climatologie de la station à l'instant t (TU), en heure locale
  var c = DROM_CLIM[code], v = c && c[p], dec = DEC_DROM[dom]; if(!v || dec==null) return null;
  var l = new Date(t+dec*36e5), we = l.getUTCDay()===0 || l.getUTCDay()===6 ? 1 : 0; return v[we*24+l.getUTCHours()];
}
function geoDomPrev(list){
  GEO.domPrev = {};
  if(!DROM_PREV.on || GEO.sim || GEO.prevDemain || GEO.prevApres || GEO.rejeu) return;
  var hs = GEO.hoursUse||[];
  if(nuitActive()) hs = (GEO.hoursHier||[]).concat(hs).filter(function(h,i,a){ return a.indexOf(h)===i; }).sort();   // nuit : la dernière mesure du territoire peut être de la veille
  if(hs.length<2) return;
  var T = hs.map(cleTU), KM = DROM_PREV.K*36e5;
  DROM.forEach(function(d){
    var dom = d[0], st = list.filter(function(s){ return s.dom===dom; }); if(!st.length) return;
    var fin = -1;                                  // dernière heure où une station de fond du territoire mesure (comme domHour)
    for(var i=hs.length-1;i>=0 && fin<0;i--) if(st.some(function(s){ var v = s.h[hs[i]]; return v && v.some(function(a){ return a!=null; }); })) fin = i;
    if(fin<0 || fin===hs.length-1) return;
    var X = st.map(function(s){                    // dernière mesure de chaque polluant à la station (24 h au plus avant cette heure)
      var b = [];
      for(var p=0;p<5;p++) for(var j=fin;j>=0 && T[fin]-T[j]<=KM;j--){ var v = s.h[hs[j]]; if(v && v[p]!=null){ b[p] = {v:v[p], t:T[j]}; break; } }
      return {s:s, b:b, c:Object.assign({},s,{h:{},prev:true,at:null})};
    });
    var set = {}, n = 0;
    for(var j=fin+1;j<hs.length;j++){
      if(!isFinite(T[j]) || T[j]-T[fin]>KM) break;
      var ok = false;
      X.forEach(function(x){
        var o = [null,null,null,null,null], m = 0;
        for(var p=0;p<5;p++){
          var b = x.b[p]; if(!b) continue; var k = Math.round((T[j]-b.t)/36e5); if(k<1 || k>DROM_PREV.K) continue;
          if(p===4){ o[4] = b.v; m++; continue; }                                  // SO₂ : dernière mesure gardée
          var c1 = domClim(x.s.code,p,T[j],dom), c0 = domClim(x.s.code,p,b.t,dom);
          o[p] = c1==null || c0==null ? b.v : Math.max(0,c1+DROM_ALPHA[p][k-1]*(b.v-c0)); m++;   // station sans climatologie : dernière mesure
        }
        if(m){ x.c.h[hs[j]] = o; ok = true; }
      });
      if(ok){ set[hs[j]] = 1; n++; }
    }
    if(n) GEO.domPrev[dom] = {set:set, st:X.map(function(x){ return x.c; }), fin:hs[fin]};
  });
}
function domPrevEch(dom,hk){ var d = GEO.domPrev && GEO.domPrev[dom]; return d ? Math.max(1,Math.min(DROM_PREV.K,Math.round((cleTU(hk)-cleTU(d.fin))/36e5))) : 0; }
function domPrevTxt(dom,hk){                        // détail de la fiche : méthode et erreur à l'échéance
  var d = GEO.domPrev && GEO.domPrev[dom]; if(!d) return "";
  var k = domPrevEch(dom,hk), e = function(p){ return frSig(DROM_ERR[p][k-1]); };
  return "Heure prévue outre-mer : valeurs aux stations calculées par Quel Air à partir de la dernière mesure de chaque station (mesures du territoire jusqu'à "+(+d.fin.slice(11,13))+" h, heure de Paris) : climatologie de la station selon le type de jour et l'heure locale, plus l'écart de la dernière mesure à cette climatologie, qui s'atténue avec l'échéance ; puis krigées. SO₂ : dernière mesure gardée. Erreur quadratique aux stations à "+k+" h d'échéance (test 2026) : NO₂ ≈ "+e(0)+", O₃ ≈ "+e(1)+", PM₁₀ ≈ "+e(2)+", PM₂,₅ ≈ "+e(3)+" µg/m³.";
}
// Ozone : stations où le classifieur donne une probabilité d'au moins 0,9 que le maximum horaire du jour dépasse 130 µg/m³
function prevhOzone(){
  var o = PREVH && PREVH.o3_130 && PREVH.o3_130.probabilites; if(!o) return [];
  return Object.keys(o).filter(function(c){ return o[c]>=0.9; }).map(function(c){ var m = GEO.meas && GEO.meas[c]; return {code:c,nom:m ? m.nom : c,p:o[c]}; })
    .sort(function(a,b){ return b.p-a.p; });
}
function geoReset(){ GEO.version++; GEO.models = {}; GEO.domH = {}; GEO.stations = null; GEO.key = ""; }
/* Relance de la carte à l'arrivée d'une donnée (calage historique, relief, AROME, vent du calage) : des arrivées rapprochées
   (moins de 80 ms) ne refont les modèles qu'une fois ; entre-temps, les mises à jour non forcées (carte au repos) attendent.
   complet : refresh() (fiche ouverte refermée, légende), sinon updateGeo(true) ; refresh() l'emporte si les deux sont demandés. */
var RELANCE = {t:0, complet:false};
function relanceCarte(modeles,complet){
  if(modeles){ GEO.models = {}; GEO.version++; GEO.key = ""; }
  if(complet) RELANCE.complet = true;
  if(RELANCE.t) return;
  RELANCE.t = setTimeout(function(){ var c = RELANCE.complet; RELANCE.t = 0; RELANCE.complet = false; if(c) refresh(); else updateGeo(true); },80);
}
/* ---------- Valeurs atypiques : test des voisins, à chaque heure ----------
   Une mesure de fond est écartée de la carte (krigeage, population exposée, prévision affichée) quand elle dépasse nettement
   celles des stations de fond voisines du même polluant : au moins 3 voisines ayant une valeur à cette heure, à moins de 150 km
   et sur le même territoire (les 20 plus proches au plus), écart à leur médiane supérieur à D et rapport
   (valeur + 5) / (médiane + 5) supérieur à F. Moins de 3 voisines : seul un plafond de vraisemblance s'applique.
   Seuils calés sur l'archive temps réel du 21 octobre au 8 décembre 2026 (40 valeurs écartées sur 914 000, dont les PM₁₀
   de Bastia Montesoro à 2 748 µg/m³ et l'ozone de Robert Bourg à 318 µg/m³), puis vérifiés sur 2023-2025 : aucune valeur
   d'ozone écartée en trois ans, 0,000 4 à 0,005 % des valeurs horaires pour les autres polluants. Le test ne juge pas la
   mesure fausse : une source très locale (feu, chantier, panache industriel) peut aussi l'expliquer ; elle n'est simplement
   pas représentative du fond. La valeur reste dans la fiche de la station, signalée comme écartée. */
/* ---------- Stations écartées du krigeage d'un polluant (classement des stations de fond, 8 décembre 2026) ----------
   Mesures horaires 2023-2026 au comportement de station trafic (deux méthodes de classement), niveau de NO₂ au-dessus de 90 % des
   stations urbaines de fond à la pointe du matin et environnement routier (BD TOPO et orthophotographie de l'IGN). La mesure reste
   affichée (fiche, étiquette, courbe, export) ; seule la carte krigée, et ce qui en dépend, s'en passe. */
var ECART_KRIG = {
  FR26014:{p:[0], motif:"boulevard à une dizaine de mètres"},
  FR09003:{p:[0], motif:"au milieu d'une place occupée par un parking"},
  FR42010:{p:[0], motif:"chaussées proches dans un quartier dense (cas limite)"}
};
function ecarteKrig(s,p){ var e = s && ECART_KRIG[s.code]; return !!(e && e.p.indexOf(p)>=0); }
var ATYP = {R:150, K:20, NMIN:3, C:5, D:[100,150,150,100,100], F:[4,3,5,5,5], PLAF:[400,360,1000,600,1000]};   // NO₂, O₃, PM₁₀, PM₂,₅, SO₂
function atypMed(a){ a.sort(function(x,y){ return x-y; }); var n = a.length, m = n>>1; return n%2 ? a[m] : (a[m-1]+a[m])/2; }
function atypTest(p,v,vals){                       // {med, n} si la valeur est atypique, sinon null
  if(vals.length>=ATYP.NMIN){ var med = atypMed(vals); return v-med>ATYP.D[p] && (v+ATYP.C)/(med+ATYP.C)>ATYP.F[p] ? {v:v,med:med,n:vals.length} : null; }
  return v>ATYP.PLAF[p] ? {v:v,med:null,n:vals.length} : null;
}
/* Pic isolé d'une heure : mesure de fond au moins 3 fois plus forte que l'heure d'avant et l'heure d'après (les deux connues) et au moins
   2 fois la médiane des stations voisines, avec un écart d'au moins PIC.T µg/m³ aux deux (NO₂, O₃, PM₁₀ : 40 ; PM₂,₅ : 25 ; SO₂ non testé).
   Archive temps réel du 21 octobre au 23 décembre 2026 : 56 valeurs (0,9 par jour, surtout des PM₁₀) que le test des voisins laissait
   passer ; à moins de 50 km, elles relevaient la carte de 7 µg/m³ en moyenne (41 au plus) pendant l'heure du pic, et leur retrait divise
   par deux l'erreur aux stations voisines à cette heure (14 → 7 µg/m³). La dernière heure n'est pas testée, faute d'heure suivante : sans
   elle, deux valeurs signalées sur trois ne sont pas des pics d'une heure. */
var PIC = {T:[40,40,40,25,0], F:3, FV:2};
function picTest(p,v,vp,vn,vals){                  // {v, med, n, pic} si la valeur est un pic isolé, sinon null
  if(!PIC.T[p] || vp==null || vn==null || vals.length<ATYP.NMIN) return null;
  var b = Math.max(vp,vn); if(!(v-b>PIC.T[p] && v>PIC.F*b)) return null;
  var med = atypMed(vals); return v-med>PIC.T[p] && v>PIC.FV*med ? {v:v,med:med,n:vals.length,pic:b} : null;
}
function hkDecale(hk,d){                           // clé d'heure « AAAA/MM/JJ HH » décalée de d heures
  var x = new Date(Date.UTC(+hk.slice(0,4),+hk.slice(5,7)-1,+hk.slice(8,10),+hk.slice(11,13)+d)), z = function(n){ return (n<10 ? "0" : "")+n; };
  return x.getUTCFullYear()+hk.charAt(4)+z(x.getUTCMonth()+1)+hk.charAt(4)+z(x.getUTCDate())+" "+z(x.getUTCHours());
}
function atypVoisins(list,s){                      // indices des voisines de s dans list (même territoire, 150 km, 20 au plus)
  var d = [];
  for(var j=0;j<list.length;j++){ var t = list[j]; if(t===s || t.code===s.code || t.dom!==s.dom) continue; var dx = s.x-t.x, dy = s.y-t.y, dd = Math.sqrt(dx*dx+dy*dy); if(dd<=ATYP.R) d.push([dd,j]); }
  d.sort(function(a,b){ return a[0]-b[0]; }); return d.slice(0,ATYP.K).map(function(x){ return x[1]; });
}
// Marque les valeurs atypiques de list aux heures données : retirées de s.h, gardées dans s.at[heure][polluant] ; renvoie leur nombre
function atypMarquer(list,hours){
  var N = list.length, vois = list.map(function(s){ return atypVoisins(list,s); }), n = 0;
  hours.forEach(function(hk){
    var hkA = hkDecale(hk,-1), hkS = hkDecale(hk,1);
    for(var p=0;p<5;p++){
      var marques = [];                             // décisions prises sur les valeurs d'origine, puis appliquées
      for(var i=0;i<N;i++){
        var o = list[i].h[hk]; if(!o || o[p]==null) continue;
        var vals = []; vois[i].forEach(function(k){ var q = list[k].h[hk]; if(q && q[p]!=null) vals.push(q[p]); });
        var r = atypTest(p,o[p],vals);
        if(!r && list[i].dom==="metro"){ var oa = list[i].h[hkA], os = list[i].h[hkS]; r = picTest(p,o[p],oa ? oa[p] : null,os ? os[p] : null,vals); }   // pic isolé d'une heure
        if(r) marques.push([i,r]);
      }
      marques.forEach(function(m){ var s = list[m[0]], at = s.at || (s.at = {}); (at[hk] || (at[hk] = []))[p] = m[1]; s.h[hk][p] = null; n++; });
    }
  });
  return n;
}
function atypDe(s,hk,p){ var a = s && s.at && s.at[hk]; return a && a[p] || null; }
function atypListe(hk){                            // valeurs écartées du jour (ou de l'heure hk), dans l'ordre des heures
  var out = [];
  (GEO.stations||[]).forEach(function(s){ if(!s.at) return; Object.keys(s.at).forEach(function(h){ if(hk ? h!==hk : nuitActive() && h.slice(0,10)!==GEO.nuit.jour) return; s.at[h].forEach(function(a,p){ if(a) out.push({s:s,hk:h,p:p,a:a}); }); }); });
  return out.sort(function(x,y){ return x.hk<y.hk ? -1 : x.hk>y.hk ? 1 : x.s.nom<y.s.nom ? -1 : 1; });
}
function atypTxt(a,p){ return POL[p][1]+" : "+fr0(a.v)+" µg/m³"+(a.pic!=null ? " pendant une heure, contre "+fr0(a.pic)+" au plus l'heure d'avant et l'heure d'après, et "+fr0(a.med)+" en médiane pour les "+a.n+" stations voisines" : a.med!=null ? ", contre "+fr0(a.med)+" en médiane pour les "+a.n+" stations voisines" : ", au-delà du plafond de vraisemblance ("+fr0(ATYP.PLAF[p])+"), sans assez de stations voisines pour comparer"); }
// Jours archivés (veille, avant-veille) : même test, les voisines étant lues dans les mêmes fichiers d'archive
function atypArchive(s,out,ms,garde){
  if(GEO.sim || !GEO.stations) return;
  var vo = atypVoisins(GEO.stations,s).map(function(k){ return GEO.stations[k]; }), idx = vo.map(function(t){
    var mm = new Map(), dec = decalageOrg(t.org);
    ms.forEach(function(m){ if(!m || m.err) return; (m.get(t.code)||[]).forEach(function(r){ var hk = cleParis(r[0],dec); if(garde[hk.slice(0,10)]) mm.set(hk,r[1]); }); });
    return mm;
  });
  out.at = {};
  out.forEach(function(v,hk){
    for(var p=0;p<5;p++){
      var c = ARCH_POL[p], x = v[c]; if(x==null) continue;
      var vals = []; idx.forEach(function(mm){ var w = mm.get(hk); if(w && w[c]!=null) vals.push(w[c]); });
      var r = atypTest(p,x,vals);
      if(!r && s.dom==="metro"){ var va = out.get(hkDecale(hk,-1)), vs = out.get(hkDecale(hk,1)); r = picTest(p,x,va ? va[c] : null,vs ? vs[c] : null,vals); }
      if(r){ (out.at[hk] || (out.at[hk] = []))[p] = r; v[c] = null; }
    }
  });
}
// Constitue la liste des stations de fond utilisables (réelles si les deux fichiers sont lus, fictives sinon)
function geoPrepare(){
  var R = GEO.relecture;
  if(R && R.sig===JSON.stringify(GEO.counts||{}) && !GEO.sim && GEO.stations && GEO.prevEmis===(PREVH ? PREVH.emis : "") && GEO.prevJour===(state.day||0)){ return; }   // relecture sans nouvelle mesure ni nouvelle prévision : rien à recalculer
  var src;
  if(GEO.meas && Object.keys(GEO.meas).some(coordDe)){ GEO.sim = false; src = {meas:GEO.meas,coords:null,hours:GEO.hours,counts:GEO.counts}; }
  else if(!GEO.lu1){ GEO.sim = false; GEO.stations = null; setTimeout(statutVue,0); return; }   // première lecture en cours : « Lecture des mesures horaires… »
  else{ GEO.sim = true; src = GEO.demo || (GEO.demo = simFond()); }               // lecture impossible : valeurs de démonstration
  // Heures de tête trop peu renseignées écartées (garde-fou) : le fichier du jour est limité au jour de Paris et 0 h est reprise
  // du fichier de la veille (depuis le 27 novembre) ; si ce dernier manque, le curseur et l'animation commencent à 1 h.
  if(!GEO.sim && src.hours.length>1){
    var mxT = 0; src.hours.forEach(function(h){ if((src.counts[h]||0)>mxT) mxT = src.counts[h]; });
    var i0 = 0; while(i0<src.hours.length-1 && (src.counts[src.hours[i0]]||0)<0.4*mxT) i0++;
    if(i0) src = {meas:src.meas,coords:src.coords,hours:src.hours.slice(i0),counts:src.counts};
  }
  var list = [], sans = 0, ecart = 0;
  Object.keys(src.meas).forEach(function(code){
    var st = src.meas[code];
    var c = src.coords ? src.coords[code] : coordDe(code); if(!c){ sans++; return; }
    var dom = domaine(c[0],c[1]); if(!dom) return;
    list.push({code:code,nom:st.nom,org:st.org,type:[st.impl,st.infl].filter(Boolean).join(" · "),lon:c[0],lat:c[1],dom:dom,x:kmX(dom,c[0]),y:kmY(dom,c[1]),h:st.h,at:st.at || (st.at = {})});
  });
  if(!GEO.sim && GEO.exclus) Object.keys(GEO.exclus).forEach(function(c){ if(!src.meas[c]) ecart++; });
  if(!GEO.sim) atypMarquer(list,src.hours);                                         // valeurs atypiques (test des voisins) retirées avant tout calcul
  var pv = geoPrevAjout(src,list);                                                  // prévision jusqu'à minuit, après la dernière heure bien mesurée
  if(!GEO.sim && GEO.prevSt) atypMarquer(GEO.prevSt,Object.keys(GEO.prevSet));     // même test sur les valeurs prévues aux stations
  var nuit = nuitActive(), hMes = nuit ? src.hours.filter(function(h){ return h<=GEO.nuit.fin; }) : src.hours;   // nuit sans prévision : dernières heures mesurées, la veille
  GEO.stations = list; GEO.sans = sans; GEO.ecart = ecart; GEO.hoursUse = pv ? pv.hours : hMes; GEO.countsUse = src.counts;
  GEO.hoursMes = nuit ? [] : src.hours; GEO.hoursHier = nuit ? src.hours : null;    // hoursMes : heures mesurées du jour ; hoursHier : soirée de la veille, la nuit
  geoDomPrev(list);                                                                 // outre-mer : valeurs prévues après la dernière heure mesurée du territoire
  GEO.models = {}; GEO.domH = {}; GEO.version++; GEO.key = "";
  if(typeof perfOuvert==="function" && perfOuvert() && !GEO.sim) setTimeout(perfOuvrir,50);
  else if(typeof perfFond==="function" && !GEO.sim) setTimeout(perfFond,5000);       // calcul d'avance de l'onglet Évaluation, quand le navigateur est libre
  // Heure par défaut à revoir quand la liste des heures change, ou quand on passe des stations fictives aux mesures (mêmes heures)
  var HS = GEO.hoursUse, cleH = (GEO.sim ? "fictif|" : "mesures|")+HS.join();             // heures mesurées, puis heures prévues
  if(state.geoI==null || state.geoI>=HS.length || GEO.hoursKey!==cleH || R){
    var mx0 = 0, k; for(k in src.counts) if(src.counts[k]>mx0) mx0 = src.counts[k];
    state.geoI = HS.length-1;
    for(var j=HS.length-1;j>=0;j--) if(!estPrev(HS[j]) && src.counts[HS[j]]>=0.4*mx0){ state.geoI = j; break; }   // dernière heure suffisamment renseignée
    if(nuit && pv && !GEO.prevDemain && !GEO.prevApres) state.geoI = Math.max(0,HS.indexOf(GEO.nuit.jour+" "+("0"+heureParis()).slice(-2)));   // nuit : heure en cours, prévue
    if(GEO.prevDemain) state.geoI = Math.max(0,HS.findIndex(function(h){ return h.slice(11,13)==="00"; }));   // lendemain : à partir de 0 h
    if(R && R.hk && !R.derniere){ var qk = HS.indexOf(R.hk); if(qk>=0) state.geoI = qk; }        // relecture : l'heure choisie est gardée
    if(ADR_GEOH!=null && !GEO.sim && !ADR_JOUR && !ADR_REJEU){ for(var q=0;q<HS.length;q++) if(HS[q]===ADR_GEOH.j+" "+(ADR_GEOH.h<10?"0":"")+ADR_GEOH.h){ state.geoI = q; break; } ADR_GEOH = null; }   // heure et date demandées par le lien
    GEO.hoursKey = cleH;
  }
  calage();
}
function geoHour(){ return GEO.hoursUse ? GEO.hoursUse[state.geoI] : null; }
var GEO_RELU = Date.now();
function geoRelire(){
  if(document.visibilityState!=="visible" || GEO.busy || !GEO.lu1 || GEO.rejeu || REJEU.busy || (!GEO.copieMaj && !GEO.sim) || Date.now()-GEO_RELU<9.5*60e3) return;
  GEO_RELU = Date.now();
  if(state.dates[0]!==parisDate(0)){                                              // page restée ouverte après minuit : météo et Prev'air du nouveau jour
    state.dates = [parisDate(0),parisDate(1)]; aromeLire();
    PREVJ[0] = {}; PREVJ[1] = {}; PREVJ[2] = {}; PREV_TJ = {1:0, 2:0}; PREV = PREVJ[0]; prevAuto(null,0);
  }
  var cle = GEO.hoursKey, sig = JSON.stringify(GEO.countsUse||{}), hk = geoHour(), surDerniere = hk && hk===mesuresFin();
  GEO.relecture = {cle:cle, sig:sig, hk:GEO.sim ? null : hk, derniere:surDerniere};
  lcsqaLire(true).then(function(ok){ if(ok) GEO.relu = new Date(); GEO.relecture = null; geoStatus(); });
}
setInterval(geoRelire,60e3);
document.addEventListener("visibilitychange",geoRelire);

