import React, { useCallback, useState } from 'react'
import { TextField, Button, Grid, Accordion, AccordionSummary, AccordionDetails, MenuItem, Select, ImageList, ImageListItem, Box, Typography, Stack, IconButton, Tooltip, Switch, FormControlLabel, Checkbox } from '@mui/material'
import type { CreateRoom, ImageSets } from '../protocol'
import { ExpandMoreOutlined, FileDownloadOutlined } from '@mui/icons-material'
import TransferImage from './TransferImage'
import HelpTooltip from './HelpTooltip'
import MenuBookIcon from '@mui/icons-material/MenuBook';
import RulesModal from './Modals/RulesModal'

type HomeProps = {
    allImages: ImageSets
    disabled: boolean
    onEnter: (room: string, pseudo: string, options?: CreateRoom) => void
}

function Home({ allImages, disabled, onEnter }: HomeProps) {
    const [pseudo, setPseudo] = useState('')
    const [room, setRoom] = useState('')

    const [left, setLeft] = useState<string[]>([])
    const [right, setRight] = useState<string[]>([])

    const [newRoom, setNewRoom] = useState('')
    const [newRoomRoundDuration, setNewRoomRoundDuration] = useState('')
    const [newRoomImageSet, setNewRoomImageSet] = useState('')
    const [newRoomRule, setNewRoomRule] = useState('')
    const [newRoomSizeLimitChecked, setNewRoomSizeLimitChecked] = useState(false);
    const [newRoomSizeLimit, setNewRoomSizeLimit] = useState('');
    const [labelsSwitchChecked, setLabelsSwitchChecked] = useState(false)
    const [AISwitchChecked, setAISwitchChecked] = useState(false)

    const [isRulesModalOpen, setIsRulesModalOpen] = useState(false)

    const selectedImages = newRoomImageSet && allImages[newRoomImageSet] ? allImages[newRoomImageSet] : []

    const sizeLimit = newRoomSizeLimitChecked ? Number(newRoomSizeLimit) : 1000
    const invalidLimit = !Number.isSafeInteger(sizeLimit) || sizeLimit < 1
    const canEnter = !disabled && !!pseudo.trim()
    const canCreate = canEnter && !!newRoom.trim() && !!newRoomRule.trim() &&
        !!newRoomRoundDuration && selectedImages.length > 0 && !invalidLimit &&
        (!labelsSwitchChecked || (left.length > 0 && right.length > 0))

    const handleLabelsSwitchChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        setLabelsSwitchChecked(event.target.checked)
    }

    const handleAISwitchChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        setAISwitchChecked(event.target.checked)
    }

    const callbackLabels = useCallback((newLeft: string[], newRight: string[]) => {
        setLeft(newLeft)
        setRight(newRight)
    }, [])

    const handleClickCreateRoom = () => {
        const options: CreateRoom = {
            pseudo: pseudo.trim(), roomId: newRoom.trim(), rule: newRoomRule.trim(),
            roundDuration: Number(newRoomRoundDuration), imageSet: newRoomImageSet,
            autoRun: labelsSwitchChecked, hasAI: AISwitchChecked, sizeLimit,
            acceptedImages: labelsSwitchChecked ? right : []
        }
        onEnter(options.roomId, options.pseudo, options)
    }

    const handleCheckboxChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        setNewRoomSizeLimitChecked(event.target.checked);
        if (!event.target.checked) {
          setNewRoomSizeLimit(''); // Réinitialise l'input quand le checkbox est décoché
        }
      };

    return (
        <>
        <Grid container justifyContent="center" spacing={5}>
            <Grid item textAlign="center" xs={12}>
                <Button variant="contained" color="success" endIcon={<MenuBookIcon />} onClick={() => setIsRulesModalOpen(true)} style={{ position: "absolute", left: 20 }}>
                    Règles du jeu
                </Button>
                <Typography variant="h3">ELEUS-IA</Typography>
                <Typography variant="h5">Dans la peau d'une intelligence artificielle</Typography>
            </Grid>
            <Grid item textAlign="center" xs={12}>
                <TextField required label="Pseudo" inputProps={{maxLength: 15}} value={pseudo} onChange={e => setPseudo(e.target.value)} variant="outlined" />
            </Grid>
            <Grid item xs={6}>
                <Accordion>
                    <AccordionSummary expandIcon={<ExpandMoreOutlined />} sx={{ backgroundColor: 'lightblue' }}>
                        <Stack direction="row" alignItems="center">
                            <Typography variant="h6">Rejoindre une room</Typography>
                            <HelpTooltip title="Si vous ne connaissez pas le numéro de la room, demandez à son créateur de vous le communiquer." />
                        </Stack>
                    </AccordionSummary>
                    <AccordionDetails>
                        <Stack spacing={2}>
                            <TextField label="Room code" value={room} onChange={e => setRoom(e.target.value)} variant="outlined" />
                            <Button variant="contained" disabled={!canEnter || !room.trim()} onClick={() => onEnter(room.trim(), pseudo.trim())}>Rejoindre la room !</Button>
                        </Stack>
                    </AccordionDetails>
                </Accordion>
            </Grid>
            <Grid item xs={6}>
                <Accordion>
                    <AccordionSummary expandIcon={<ExpandMoreOutlined />} sx={{ backgroundColor: 'lightblue' }}>
                        <Stack direction="row" alignItems="center">
                            <Typography variant="h6">Créer une nouvelle room</Typography>
                            <HelpTooltip title="Vous serez le maître de la room créée. Vous pourrez choisir le jeu de données, les labels ainsi que la configuration de la partie." />
                        </Stack>
                    </AccordionSummary>
                    <AccordionDetails>
                        <Stack spacing={2}>
                            <TextField required label="Room code" value={newRoom} onChange={(e) => setNewRoom(e.target.value)} variant="outlined" fullWidth />
                            <Select
                                value={newRoomRoundDuration}
                                displayEmpty
                                fullWidth
                                onChange={(e) => setNewRoomRoundDuration(e.target.value)}
                            >
                                <MenuItem value={''} selected>Sélectionne le temps offert pour chaque prédiction</MenuItem>
                                <MenuItem value={'10'}>Très court (10 secondes)</MenuItem>
                                <MenuItem value={'15'}>Court (15 secondes)</MenuItem>
                                <MenuItem value={'20'}>Moyen (20 secondes)</MenuItem>
                                <MenuItem value={'30'}>Long (30 secondes)</MenuItem>
                            </Select>
                            <Stack direction="row" justifyContent="space-between" spacing={2}>
                                <Select
                                    value={newRoomImageSet}
                                    displayEmpty
                                    fullWidth
                                    onChange={(e) => setNewRoomImageSet(e.target.value)}
                                >
                                    <MenuItem value={''} selected>Sélectionne un ensemble d'images</MenuItem>
                                    <MenuItem value={'cards'}>Cartes</MenuItem>
                                    <MenuItem value={'shapes'}>Formes</MenuItem>
                                    <MenuItem value={'faces'}>Visages</MenuItem>
                                    <MenuItem value={'cars'}>Voitures</MenuItem>
                                    <MenuItem value={'animals'}>Animaux</MenuItem>
                                    <MenuItem value={'abstract'}>Art abstrait</MenuItem>
                                    <MenuItem value={'objects'}>Objets</MenuItem>
                                    <MenuItem value={'words'}>Mots</MenuItem>
                                </Select>
                                <Tooltip title="Télécharger">
                                    <span>
                                        <IconButton color="primary" aria-label="Télécharger" disabled={!newRoomImageSet}
                                            href={`/images_to_download/${newRoomImageSet}.zip`} download="images.zip">
                                            <FileDownloadOutlined />
                                        </IconButton>
                                    </span>
                                </Tooltip>
                            </Stack>
                            {newRoomImageSet &&
                                <Box sx={{ maxHeight: 200, overflow: 'auto' }}>
                                    <ImageList variant="masonry" cols={8}>
                                        {selectedImages.slice(0, 50).map((item: string) => (
                                            <ImageListItem key={item}>
                                                <img
                                                    src={`${item}?w=50&fit=crop&auto=format`}
                                                    srcSet={`${item}?w=50&fit=crop&auto=format&dpr=2 2x`}
                                                    alt={item}
                                                    loading="lazy" />
                                            </ImageListItem>
                                        ))}
                                    </ImageList>
                                </Box>
                            }
                            <Stack direction="row" alignItems="center">
                                <FormControlLabel control={<Switch checked={labelsSwitchChecked} onChange={handleLabelsSwitchChange} />} label="Préparer les labels à l'avance" />
                                <HelpTooltip title="Cocher cette option permet de définir les labels à l'avance. Cela vous permet de ne pas avoir à catégoriser les images en cours de partie." />
                            </Stack>
                            <TransferImage key={newRoomImageSet + selectedImages.length} visible={labelsSwitchChecked} imagesList={selectedImages} callback={callbackLabels} />
                            <Stack direction="row" alignItems="center">
                                <FormControlLabel control={<Switch checked={AISwitchChecked} onChange={handleAISwitchChange} />} label="Ajouter une IA comme joueur (beta)" />
                                <HelpTooltip title="Cocher cette option va ajouter une IA à la liste des joueurs. Elle va s'entraîner à chaque image et faire ses prédictions comme tout autre joueur. Le modèle est un MobileNet-V3-small pré-entrainé identique à celui de Teachable Machine de Google." />
                            </Stack>
                            <Stack direction="row" alignItems="center">
                                <FormControlLabel
                                    control={
                                    <Checkbox
                                        checked={newRoomSizeLimitChecked}
                                        onChange={handleCheckboxChange}
                                        color="primary"
                                    />
                                    }
                                    label="Limiter le nombre de joueurs"
                                />
                                {newRoomSizeLimitChecked && (
                                    <TextField
                                    label="Entrez un nombre"
                                    inputProps={{min: 1, step: 1}}
                                    error={invalidLimit && !!newRoomSizeLimit}
                                    helperText={invalidLimit ? 'Nombre entier positif requis' : (AISwitchChecked ? 'IA comprise' : '')}
                                    type="number"
                                    value={newRoomSizeLimit}
                                    onChange={(e) => setNewRoomSizeLimit(e.target.value)}
                                    variant="outlined"
                                    margin="normal"
                                    />
                                )}
                            </Stack>
                            <TextField required label="Règle d'acceptation" multiline value={newRoomRule} onChange={(e) => setNewRoomRule(e.target.value)} variant="outlined" fullWidth />
                            <Button sx={{ marginTop: 2 }} variant="contained" disabled={!canCreate} onClick={handleClickCreateRoom}>{labelsSwitchChecked ? 'Préparer la room !' : 'Créer la room et superviser !'}</Button>
                        </Stack>
                    </AccordionDetails>
                </Accordion>
            </Grid>
        </Grid>
        <RulesModal open={isRulesModalOpen} handleClose={() => setIsRulesModalOpen(false)} />
        </>
    )
}

export default Home